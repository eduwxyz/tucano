package main

// Turns what whatsmeow hands over into the plain JSON events of PROTOCOL.md. Nothing here opens a
// socket or touches the database: lookups come in through the resolver interface, so every rule
// of reading can be tested without WhatsApp.

import (
	"encoding/base64"
	"regexp"
	"strings"
	"unicode"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

// ---------- the JSON shapes ----------

// Content is what a message says or carries, without any label: the core words it.
type Content struct {
	Type  string `json:"type"` // text | image | video | audio | sticker | document | location | contact | poll
	Text  string `json:"text,omitempty"`
	Media *Media `json:"media,omitempty"`
	Poll  *Poll  `json:"poll,omitempty"`
}

type Media struct {
	Kind     string  `json:"kind"` // image | video | audio | sticker | document
	Mime     string  `json:"mime"`
	FileName string  `json:"fileName,omitempty"`
	Size     *uint64 `json:"size,omitempty"` // what the sender declared, in bytes
	Seconds  uint32  `json:"seconds,omitempty"`
	Voice    bool    `json:"voice,omitempty"` // an audio recorded as a voice note
	Ref      string  `json:"ref,omitempty"`   // opaque: hand it back to `download`
}

type Poll struct {
	Name            string   `json:"name"`
	Options         []string `json:"options"`
	SelectableCount uint32   `json:"selectableCount"`
}

type Quoted struct {
	ID      string   `json:"id"`
	FromMe  bool     `json:"fromMe"`
	Sender  string   `json:"sender,omitempty"` // the author's phone (digits), when known
	Content *Content `json:"content,omitempty"`
}

type MessageEvent struct {
	Event    string  `json:"event"` // "message"
	ID       string  `json:"id"`
	Chat     string  `json:"chat"`
	Phone    string  `json:"phone,omitempty"`
	FromMe   bool    `json:"fromMe"`
	Ours     bool    `json:"ours"`
	PushName string  `json:"pushName,omitempty"`
	At       int64   `json:"at"`
	Live     bool    `json:"live"`
	Offline  bool    `json:"offline,omitempty"`
	Content  Content `json:"content"`
	Quoted   *Quoted `json:"quoted,omitempty"`
}

type ChangeEvent struct {
	Event   string   `json:"event"` // "change"
	Kind    string   `json:"kind"`  // edit | delete | reaction
	Chat    string   `json:"chat"`
	Phone   string   `json:"phone,omitempty"`
	Target  string   `json:"target"`
	FromMe  bool     `json:"fromMe"`
	Content *Content `json:"content,omitempty"` // edit: the new content
	Emoji   *string  `json:"emoji,omitempty"`   // reaction: "" means it was taken back
	At      int64    `json:"at"`
}

type ContactEvent struct {
	Event        string `json:"event"` // "contact"
	Chat         string `json:"chat"`
	Phone        string `json:"phone,omitempty"`
	Name         string `json:"name,omitempty"`         // saved on the phone
	PushName     string `json:"pushName,omitempty"`     // the name the person chose
	BusinessName string `json:"businessName,omitempty"` // a business account's verified name
	LastAt       int64  `json:"lastAt,omitempty"`
}

// ---------- ids ----------

// resolver finds the phone id behind a hidden (LID) id. nil is allowed: ids then stay as they came.
type resolver interface {
	PNForLID(lid types.JID) (types.JID, bool)
}

// self is this number, as a phone id and as a hidden id.
type self struct {
	PN  types.JID
	LID types.JID
}

func (s self) is(j types.JID) bool {
	if j.IsEmpty() {
		return false
	}
	return (!s.PN.IsEmpty() && j.User == s.PN.User) || (!s.LID.IsEmpty() && j.User == s.LID.User)
}

// keepChat: one-to-one conversations only. Groups, broadcasts, status, channels and bots are not.
func keepChat(j types.JID) bool {
	if j.User == "" {
		return false
	}
	return j.Server == types.DefaultUserServer || j.Server == types.HiddenUserServer
}

// canonical is the id a conversation is kept under: the phone id when it is known, since the LID is
// only a stand-in. `alt` is the other id WhatsApp sent along, when it did.
func canonical(r resolver, jid, alt types.JID) types.JID {
	jid = jid.ToNonAD()
	if jid.Server != types.HiddenUserServer {
		return jid
	}
	if !alt.IsEmpty() && alt.Server == types.DefaultUserServer {
		return alt.ToNonAD()
	}
	if r != nil {
		if pn, ok := r.PNForLID(jid); ok && !pn.IsEmpty() {
			return pn.ToNonAD()
		}
	}
	return jid
}

func phoneOf(j types.JID) string {
	if j.Server == types.DefaultUserServer {
		return j.User
	}
	return ""
}

var digitsOnly = regexp.MustCompile(`^\d{5,20}$`)

// parseChat reads a chat id from the core: "5511900000000", "5511900000000@s.whatsapp.net" or "…@lid".
func parseChat(s string) (types.JID, *ProtoError) {
	s = strings.TrimSpace(s)
	if s == "" {
		return types.EmptyJID, perr(codeBadRequest, "chat is required")
	}
	if digitsOnly.MatchString(strings.TrimPrefix(s, "+")) {
		return types.NewJID(strings.TrimPrefix(s, "+"), types.DefaultUserServer), nil
	}
	j, err := types.ParseJID(s)
	if err != nil {
		return types.EmptyJID, perr(codeBadRequest, "chat is not a WhatsApp id")
	}
	j = j.ToNonAD()
	if j.Server == types.GroupServer {
		return types.EmptyJID, perr(codeUnsupportedChat, "groups are not supported")
	}
	if !keepChat(j) {
		return types.EmptyJID, perr(codeUnsupportedChat, "only one-to-one chats are supported")
	}
	return j, nil
}

// ---------- names ----------

// cleanName: a name from the other side is only ever a label: never a path, never long.
func cleanName(name string) string {
	name = strings.ReplaceAll(name, "\\", "/")
	if i := strings.LastIndex(name, "/"); i >= 0 {
		name = name[i+1:]
	}
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if r := []rune(name); len(r) > 120 {
		name = strings.TrimSpace(string(r[:120]))
	}
	return name
}

// ---------- content ----------

// unwrap opens the envelopes a message may come in (disappearing chats, view once, captioned documents, edits).
func unwrap(m *waE2E.Message) *waE2E.Message {
	for i := 0; i < 6 && m != nil; i++ {
		var inner *waE2E.Message
		switch {
		case m.GetEphemeralMessage().GetMessage() != nil:
			inner = m.GetEphemeralMessage().GetMessage()
		case m.GetViewOnceMessage().GetMessage() != nil:
			inner = m.GetViewOnceMessage().GetMessage()
		case m.GetViewOnceMessageV2().GetMessage() != nil:
			inner = m.GetViewOnceMessageV2().GetMessage()
		case m.GetViewOnceMessageV2Extension().GetMessage() != nil:
			inner = m.GetViewOnceMessageV2Extension().GetMessage()
		case m.GetDocumentWithCaptionMessage().GetMessage() != nil:
			inner = m.GetDocumentWithCaptionMessage().GetMessage()
		case m.GetEditedMessage().GetMessage() != nil:
			inner = m.GetEditedMessage().GetMessage()
		case m.GetDeviceSentMessage().GetMessage() != nil:
			inner = m.GetDeviceSentMessage().GetMessage()
		}
		if inner == nil {
			break
		}
		m = inner
	}
	return m
}

type mediaMsg interface {
	GetMimetype() string
	GetFileLength() uint64
}

func mediaOf(kind string, m mediaMsg, fallbackMime string, ref string) *Media {
	out := &Media{Kind: kind, Mime: m.GetMimetype(), Ref: ref}
	if out.Mime == "" {
		out.Mime = fallbackMime
	}
	if n := m.GetFileLength(); n > 0 {
		out.Size = &n
	}
	return out
}

// refOf packs only what a later download needs (keys, hashes, path), not the thumbnail or the context.
func refOf(m *waE2E.Message) string {
	b, err := proto.Marshal(m)
	if err != nil {
		return ""
	}
	return base64.StdEncoding.EncodeToString(b)
}

// mediaRef: a message holding a copy of one media part, stripped of what download doesn't need.
func mediaRef(kind string, src proto.Message) string {
	c := proto.Clone(src)
	switch v := c.(type) {
	case *waE2E.ImageMessage:
		v.JPEGThumbnail, v.ContextInfo, v.Caption = nil, nil, nil
		return refOf(&waE2E.Message{ImageMessage: v})
	case *waE2E.VideoMessage:
		v.JPEGThumbnail, v.ContextInfo, v.Caption = nil, nil, nil
		if kind == "ptv" {
			return refOf(&waE2E.Message{PtvMessage: v})
		}
		return refOf(&waE2E.Message{VideoMessage: v})
	case *waE2E.AudioMessage:
		v.ContextInfo, v.Waveform = nil, nil
		return refOf(&waE2E.Message{AudioMessage: v})
	case *waE2E.StickerMessage:
		v.PngThumbnail, v.ContextInfo = nil, nil
		return refOf(&waE2E.Message{StickerMessage: v})
	case *waE2E.DocumentMessage:
		v.JPEGThumbnail, v.ContextInfo, v.Caption = nil, nil, nil
		return refOf(&waE2E.Message{DocumentMessage: v})
	}
	return ""
}

func pollOf(m *waE2E.Message) *waE2E.PollCreationMessage {
	for _, p := range []*waE2E.PollCreationMessage{m.GetPollCreationMessage(), m.GetPollCreationMessageV2(), m.GetPollCreationMessageV3(), m.GetPollCreationMessageV5(), m.GetPollCreationMessageV6()} {
		if p != nil {
			return p
		}
	}
	if inner := m.GetPollCreationMessageV4().GetMessage(); inner != nil {
		return pollOf(inner)
	}
	return nil
}

// contentOf reads a message's content; nil when it is not a message a person reads (reactions,
// protocol messages, poll votes, anything unknown). withRef adds the download reference to media.
func contentOf(raw *waE2E.Message, withRef bool) *Content {
	m := unwrap(raw)
	if m == nil {
		return nil
	}
	ref := func(kind string, src proto.Message) string {
		if !withRef {
			return ""
		}
		return mediaRef(kind, src)
	}
	switch {
	case m.Conversation != nil && m.GetConversation() != "":
		return &Content{Type: "text", Text: m.GetConversation()}
	case m.GetExtendedTextMessage().GetText() != "":
		return &Content{Type: "text", Text: m.GetExtendedTextMessage().GetText()}
	case m.GetImageMessage() != nil:
		v := m.GetImageMessage()
		return &Content{Type: "image", Text: strings.TrimSpace(v.GetCaption()), Media: mediaOf("image", v, "image/jpeg", ref("image", v))}
	case m.GetVideoMessage() != nil:
		v := m.GetVideoMessage()
		md := mediaOf("video", v, "video/mp4", ref("video", v))
		md.Seconds = v.GetSeconds()
		return &Content{Type: "video", Text: strings.TrimSpace(v.GetCaption()), Media: md}
	case m.GetPtvMessage() != nil:
		v := m.GetPtvMessage()
		md := mediaOf("video", v, "video/mp4", ref("ptv", v))
		md.Seconds = v.GetSeconds()
		return &Content{Type: "video", Media: md}
	case m.GetAudioMessage() != nil:
		v := m.GetAudioMessage()
		md := mediaOf("audio", v, "audio/ogg", ref("audio", v))
		md.Seconds = v.GetSeconds()
		md.Voice = v.GetPTT()
		return &Content{Type: "audio", Media: md}
	case m.GetStickerMessage() != nil:
		v := m.GetStickerMessage()
		return &Content{Type: "sticker", Media: mediaOf("sticker", v, "image/webp", ref("sticker", v))}
	case m.GetDocumentMessage() != nil:
		v := m.GetDocumentMessage()
		md := mediaOf("document", v, "application/octet-stream", ref("document", v))
		md.FileName = cleanName(v.GetFileName())
		return &Content{Type: "document", Text: strings.TrimSpace(v.GetCaption()), Media: md}
	case m.GetLocationMessage() != nil || m.GetLiveLocationMessage() != nil:
		return &Content{Type: "location"}
	case m.GetContactMessage() != nil || m.GetContactsArrayMessage() != nil:
		return &Content{Type: "contact"}
	}
	if p := pollOf(m); p != nil {
		opts := make([]string, 0, len(p.GetOptions()))
		for _, o := range p.GetOptions() {
			if name := strings.TrimSpace(o.GetOptionName()); name != "" {
				opts = append(opts, name)
			}
		}
		return &Content{Type: "poll", Poll: &Poll{Name: strings.TrimSpace(p.GetName()), Options: opts, SelectableCount: p.GetSelectableOptionsCount()}}
	}
	return nil
}

type withContext interface {
	GetContextInfo() *waE2E.ContextInfo
}

// contextOf: the context (what it answers) of whichever part the message carries.
func contextOf(m *waE2E.Message) *waE2E.ContextInfo {
	m = unwrap(m)
	if m == nil {
		return nil
	}
	parts := []withContext{m.GetExtendedTextMessage(), m.GetImageMessage(), m.GetVideoMessage(), m.GetPtvMessage(), m.GetAudioMessage(), m.GetDocumentMessage(), m.GetStickerMessage(), m.GetLocationMessage(), m.GetLiveLocationMessage(), m.GetContactMessage(), m.GetContactsArrayMessage()}
	if p := pollOf(m); p != nil {
		parts = append(parts, p)
	}
	for _, p := range parts {
		if ci := p.GetContextInfo(); ci != nil {
			return ci
		}
	}
	return nil
}

// quotedOf: the message this one answers.
func quotedOf(m *waE2E.Message, me self) *Quoted {
	ci := contextOf(m)
	if ci == nil || ci.GetStanzaID() == "" {
		return nil
	}
	q := &Quoted{ID: ci.GetStanzaID(), Content: contentOf(ci.GetQuotedMessage(), false)}
	if p, err := types.ParseJID(ci.GetParticipant()); err == nil && !p.IsEmpty() {
		q.FromMe = me.is(p)
		q.Sender = phoneOf(p.ToNonAD())
	}
	return q
}

// ---------- events.Message → one event ----------

type normalizer struct {
	r       resolver
	me      self
	ours    func(id string) bool // this program sent it
	offline bool                 // the backlog delivered right after connecting is still arriving
}

// chatOf: the conversation of a message and the id it is kept under; ok false for what isn't one-to-one.
func (n *normalizer) chatOf(info *types.MessageInfo, alt types.JID) (types.JID, bool) {
	chat := info.Chat
	if !keepChat(chat) || info.IsGroup {
		return types.EmptyJID, false
	}
	if alt.IsEmpty() {
		if info.IsFromMe {
			alt = info.RecipientAlt
		} else {
			alt = info.SenderAlt
		}
	}
	return canonical(n.r, chat, alt), true
}

// normalize turns a message into a MessageEvent, a ChangeEvent, or nil (not something the core keeps).
// live is false for history; chatAlt is the phone id of the conversation when the caller knows it.
func (n *normalizer) normalize(evt *events.Message, live bool, chatAlt types.JID) any {
	if evt == nil || evt.Message == nil || evt.Info.ID == "" {
		return nil
	}
	chat, ok := n.chatOf(&evt.Info, chatAlt)
	if !ok {
		return nil
	}
	at := evt.Info.Timestamp.UnixMilli()
	if evt.Info.Timestamp.IsZero() {
		at = 0
	}
	m := evt.Message
	ours := n.ours != nil && n.ours(evt.Info.ID)

	// Something that happened to a message that already exists. Ours were already known to the core.
	if r := m.GetReactionMessage(); r != nil && r.GetKey().GetID() != "" {
		if ours || !live {
			return nil
		}
		emoji := r.GetText()
		return &ChangeEvent{Event: "change", Kind: "reaction", Chat: chat.String(), Phone: phoneOf(chat), Target: r.GetKey().GetID(), FromMe: evt.Info.IsFromMe, Emoji: &emoji, At: at}
	}
	if p := m.GetProtocolMessage(); p != nil {
		if ours || !live || p.GetKey().GetID() == "" {
			return nil
		}
		switch p.GetType() {
		case waE2E.ProtocolMessage_REVOKE:
			return &ChangeEvent{Event: "change", Kind: "delete", Chat: chat.String(), Phone: phoneOf(chat), Target: p.GetKey().GetID(), FromMe: evt.Info.IsFromMe, At: at}
		case waE2E.ProtocolMessage_MESSAGE_EDIT:
			c := contentOf(p.GetEditedMessage(), false)
			if c == nil {
				return nil
			}
			if ts := p.GetTimestampMS(); ts > 0 {
				at = ts
			}
			return &ChangeEvent{Event: "change", Kind: "edit", Chat: chat.String(), Phone: phoneOf(chat), Target: p.GetKey().GetID(), FromMe: evt.Info.IsFromMe, Content: c, At: at}
		}
		return nil
	}

	c := contentOf(m, true)
	if c == nil {
		return nil
	}
	out := &MessageEvent{
		Event:   "message",
		ID:      evt.Info.ID,
		Chat:    chat.String(),
		Phone:   phoneOf(chat),
		FromMe:  evt.Info.IsFromMe,
		Ours:    ours,
		At:      at,
		Live:    live,
		Offline: live && n.offline,
		Content: *c,
		Quoted:  quotedOf(m, n.me),
	}
	if !evt.Info.IsFromMe {
		out.PushName = evt.Info.PushName
	}
	return out
}
