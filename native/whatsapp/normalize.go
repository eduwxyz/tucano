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

// Author is who wrote in a group. ID is kept as WhatsApp sent it (phone or hidden id): answering, reacting
// to or marking that message as read has to name its author the same way.
type Author struct {
	ID    string `json:"id"`
	Phone string `json:"phone,omitempty"`
	Name  string `json:"name,omitempty"` // saved on the phone, or else the one the person chose
}

type MessageEvent struct {
	Event      string  `json:"event"` // "message"
	ID         string  `json:"id"`
	Chat       string  `json:"chat"`
	Phone      string  `json:"phone,omitempty"`
	FromMe     bool    `json:"fromMe"`
	Ours       bool    `json:"ours"`
	PushName   string  `json:"pushName,omitempty"`
	Author     *Author `json:"author,omitempty"`     // groups only, and not when fromMe
	MentionsMe bool    `json:"mentionsMe,omitempty"` // groups only: this number was mentioned with @
	At         int64   `json:"at"`
	Live       bool    `json:"live"`
	Offline    bool    `json:"offline,omitempty"`
	Content    Content `json:"content"`
	Quoted     *Quoted `json:"quoted,omitempty"`
}

type ChangeEvent struct {
	Event   string   `json:"event"` // "change"
	Kind    string   `json:"kind"`  // edit | delete | reaction
	Chat    string   `json:"chat"`
	Phone   string   `json:"phone,omitempty"`
	Target  string   `json:"target"`
	FromMe  bool     `json:"fromMe"`
	Author  *Author  `json:"author,omitempty"`  // groups only: who did it, not when fromMe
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

// isPerson: a phone id or a hidden id. Broadcasts, status, channels and bots are not.
func isPerson(j types.JID) bool {
	return j.User != "" && (j.Server == types.DefaultUserServer || j.Server == types.HiddenUserServer)
}

func isGroup(j types.JID) bool {
	return j.User != "" && j.Server == types.GroupServer
}

// keepChat: the conversations the core hears about, one-to-one and groups. Which groups are read is its choice.
func keepChat(j types.JID) bool {
	return isPerson(j) || isGroup(j)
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

// parseChat reads a chat id from the core: "5511900000000", "5511900000000@s.whatsapp.net", "…@lid" or "…@g.us".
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
	if !keepChat(j) {
		return types.EmptyJID, perr(codeUnsupportedChat, "only one-to-one chats and groups are supported")
	}
	return j, nil
}

// parseAuthor reads who wrote a message of a group, as its message event said it.
func parseAuthor(s string) (types.JID, *ProtoError) {
	j, err := types.ParseJID(strings.TrimSpace(s))
	if err != nil || !isPerson(j) {
		return types.EmptyJID, perr(codeBadRequest, "author must be the id of who wrote that message in the group")
	}
	return j.ToNonAD(), nil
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

// label: a person's name as one short line. It is chosen by them, so it can't break the lines it is shown in.
func label(name string) string {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == '\u2028' || r == '\u2029' {
			return ' '
		}
		return r
	}, name))
	if r := []rune(name); len(r) > 60 {
		name = strings.TrimSpace(string(r[:60]))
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

// ---------- groups ----------

var mentionToken = regexp.MustCompile(`@\d{5,20}`)

// mentions: whether m names this number with @, and its text with each "@<digits>" WhatsApp writes turned into
// "@<name>", since the digits are often a hidden id that says nothing to a reader.
func (n *normalizer) mentions(m *waE2E.Message, text string) (string, bool) {
	names, mine := map[string]string{}, false
	for _, id := range contextOf(m).GetMentionedJID() {
		j, err := types.ParseJID(id)
		if err != nil || !isPerson(j) {
			continue
		}
		mine = mine || n.me.is(j)
		if a := n.author(j, types.EmptyJID, ""); a.Name != "" {
			names["@"+j.User] = "@" + a.Name
		} else if a.Phone != "" {
			names["@"+j.User] = "@" + a.Phone
		}
	}
	if len(names) == 0 {
		return text, mine
	}
	return mentionToken.ReplaceAllStringFunc(text, func(t string) string {
		if name, ok := names[t]; ok {
			return name
		}
		return t
	}), mine
}

// author: a person of a group. The name saved on the phone wins over the one they chose.
func (n *normalizer) author(jid, alt types.JID, pushName string) *Author {
	jid = jid.ToNonAD()
	who := canonical(n.r, jid, alt)
	a := &Author{ID: jid.String(), Phone: phoneOf(who)}
	if n.name != nil {
		if a.Name = label(n.name(who)); a.Name == "" && who != jid {
			a.Name = label(n.name(jid))
		}
	}
	if a.Name == "" {
		a.Name = label(pushName)
	}
	return a
}

// authorOf: who wrote (or did) something in a group; nil in a one-to-one chat and for this number itself.
func (n *normalizer) authorOf(info *types.MessageInfo) *Author {
	if !isGroup(info.Chat) || info.IsFromMe || !isPerson(info.Sender) {
		return nil
	}
	return n.author(info.Sender, info.SenderAlt, info.PushName)
}

// ---------- events.Message → one event ----------

type normalizer struct {
	r       resolver
	name    func(types.JID) string // what a person is called here, "" when unknown; nil is allowed
	me      self
	ours    func(id string) bool // this program sent it
	offline bool                 // the backlog delivered right after connecting is still arriving
}

// chatOf: the conversation of a message and the id it is kept under; ok false for what is neither one-to-one
// nor a group (whatsmeow also calls a broadcast list a group).
func (n *normalizer) chatOf(info *types.MessageInfo, alt types.JID) (types.JID, bool) {
	chat := info.Chat
	if isGroup(chat) {
		// Without its author a group's message can't be shown, answered or told from this number's own.
		return chat.ToNonAD(), info.IsFromMe || isPerson(info.Sender)
	}
	if !isPerson(chat) || info.IsGroup {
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
	group := isGroup(chat)

	// Something that happened to a message that already exists. Ours were already known to the core.
	if r := m.GetReactionMessage(); r != nil && r.GetKey().GetID() != "" {
		if ours || !live {
			return nil
		}
		emoji := r.GetText()
		return &ChangeEvent{Event: "change", Kind: "reaction", Chat: chat.String(), Phone: phoneOf(chat), Target: r.GetKey().GetID(), FromMe: evt.Info.IsFromMe, Author: n.authorOf(&evt.Info), Emoji: &emoji, At: at}
	}
	if p := m.GetProtocolMessage(); p != nil {
		if ours || !live || p.GetKey().GetID() == "" {
			return nil
		}
		switch p.GetType() {
		case waE2E.ProtocolMessage_REVOKE:
			return &ChangeEvent{Event: "change", Kind: "delete", Chat: chat.String(), Phone: phoneOf(chat), Target: p.GetKey().GetID(), FromMe: evt.Info.IsFromMe, Author: n.authorOf(&evt.Info), At: at}
		case waE2E.ProtocolMessage_MESSAGE_EDIT:
			c := contentOf(p.GetEditedMessage(), false)
			if c == nil {
				return nil
			}
			if group {
				c.Text, _ = n.mentions(p.GetEditedMessage(), c.Text)
			}
			if ts := p.GetTimestampMS(); ts > 0 {
				at = ts
			}
			return &ChangeEvent{Event: "change", Kind: "edit", Chat: chat.String(), Phone: phoneOf(chat), Target: p.GetKey().GetID(), FromMe: evt.Info.IsFromMe, Author: n.authorOf(&evt.Info), Content: c, At: at}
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
	if group {
		out.Author = n.authorOf(&evt.Info)
		out.Content.Text, out.MentionsMe = n.mentions(m, out.Content.Text)
	}
	return out
}
