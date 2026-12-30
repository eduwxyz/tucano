package main

// The commands of PROTOCOL.md. Each one checks its fields, runs with a time limit, and answers with
// a result or a ProtoError. Rules about who may send what, and how often, are the core's.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"
)

const (
	sendTimeout     = 60 * time.Second
	fileTimeout     = 120 * time.Second // a file goes up slower than a text
	actionTimeout   = 30 * time.Second
	downloadTimeout = 120 * time.Second
	maxText         = 65536 // WhatsApp's own ceiling is far above the core's (4096); this only stops nonsense
	maxFileOut      = 100 * 1024 * 1024
	maxPollOptions  = 12
	maxReadIDs      = 200
	maxHistory      = 50
)

// Reply names the message being answered. text is the line shown in the quote (it can't be empty).
type Reply struct {
	ID     string `json:"id"`
	FromMe bool   `json:"fromMe"`
	Author string `json:"author"` // in a group, who wrote it (its message event's author.id), unless fromMe
	Text   string `json:"text"`
}

type SendResult struct {
	MessageID string `json:"messageId"`
	At        int64  `json:"at"`
}

func register(srv *Server, s *Session, stop func()) {
	srv.Handle("ping", func(context.Context, json.RawMessage) (any, error) {
		return map[string]any{"pong": true, "version": version}, nil
	})
	srv.Handle("shutdown", func(context.Context, json.RawMessage) (any, error) {
		go stop()
		return nil, nil
	})
	srv.Handle("status", func(ctx context.Context, _ json.RawMessage) (any, error) {
		return s.Status(ctx), nil
	})
	srv.Handle("connect", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := decode[struct {
			Phone      string `json:"phone"`
			OnlyLinked bool   `json:"onlyLinked"`
		}](raw)
		if err != nil {
			return nil, err
		}
		if p.Phone != "" {
			d := onlyDigits(p.Phone)
			if len(d) < 7 || strings.HasPrefix(d, "0") {
				return nil, perr(codeBadRequest, "phone must be the full international number")
			}
		}
		return s.Connect(p.Phone, p.OnlyLinked)
	})
	srv.Handle("disconnect", func(context.Context, json.RawMessage) (any, error) {
		s.Disconnect()
		return nil, nil
	})
	srv.Handle("logout", func(ctx context.Context, _ json.RawMessage) (any, error) {
		return s.Logout(ctx)
	})
	srv.Handle("send_text", s.sendText)
	srv.Handle("send_file", s.sendFile)
	srv.Handle("send_poll", s.sendPoll)
	srv.Handle("react", s.react)
	srv.Handle("edit", s.edit)
	srv.Handle("revoke", s.revoke)
	srv.Handle("mark_read", s.markRead)
	srv.Handle("presence", s.presence)
	srv.Handle("download", s.download)
	srv.Handle("request_history", s.requestHistory)
	srv.Handle("check_phone", s.checkPhone)
	srv.Handle("contacts", s.contacts)
	srv.Handle("contact", s.contactOne)
	srv.Handle("groups", s.groups)
}

// ---------- sending ----------

// ownJID: this number, in the same kind of id as the chat (phone or hidden). Groups go by hidden ids.
func ownJID(cli *whatsmeow.Client, chat types.JID) types.JID {
	if chat.Server == types.HiddenUserServer || isGroup(chat) {
		if lid := cli.Store.GetLID(); !lid.IsEmpty() {
			return lid.ToNonAD()
		}
	}
	if cli.Store.ID != nil {
		return cli.Store.ID.ToNonAD()
	}
	return types.EmptyJID
}

// writerOf: who wrote a message of a chat. In a one-to-one chat, this number or the other person; in a group, the core says.
func writerOf(cli *whatsmeow.Client, chat types.JID, fromMe bool, author string) (types.JID, *ProtoError) {
	if fromMe {
		return ownJID(cli, chat), nil
	}
	if isGroup(chat) {
		return parseAuthor(author)
	}
	return chat, nil
}

// contextFor: the quote of a reply.
func contextFor(cli *whatsmeow.Client, chat types.JID, r *Reply) (*waE2E.ContextInfo, *ProtoError) {
	if r == nil || r.ID == "" {
		return nil, nil
	}
	author, pe := writerOf(cli, chat, r.FromMe, r.Author)
	if pe != nil {
		return nil, pe
	}
	text := strings.TrimSpace(r.Text)
	if text == "" {
		text = "…"
	}
	return &waE2E.ContextInfo{
		StanzaID:      proto.String(r.ID),
		Participant:   proto.String(author.String()),
		QuotedMessage: &waE2E.Message{Conversation: proto.String(text)},
	}, nil
}

// send sends one message with an id of ours, known before it leaves so its echo is never taken for a person.
func (s *Session) send(cli *whatsmeow.Client, chat types.JID, msg *waE2E.Message, timeout time.Duration) (SendResult, error) {
	id := cli.GenerateMessageID()
	s.sent.add(id)
	ctx, cancel := context.WithTimeout(s.root, timeout)
	defer cancel()
	resp, err := cli.SendMessage(ctx, chat, msg, whatsmeow.SendRequestExtra{ID: id})
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, whatsmeow.ErrIQTimedOut) {
			return SendResult{}, &ProtoError{Code: codeUnconfirmed, Message: "WhatsApp did not confirm the message in time", MessageID: id}
		}
		return SendResult{}, perr(codeFailed, "WhatsApp did not accept the message: %v", err)
	}
	if resp.ID == "" {
		resp.ID = id
	}
	at := resp.Timestamp.UnixMilli()
	if resp.Timestamp.IsZero() {
		at = time.Now().UnixMilli()
	}
	return SendResult{MessageID: resp.ID, At: at}, nil
}

func checkText(text string, required bool) *ProtoError {
	if required && strings.TrimSpace(text) == "" {
		return perr(codeBadRequest, "text is empty")
	}
	if utf8.RuneCountInString(text) > maxText {
		return perr(codeBadRequest, "text is too long")
	}
	return nil
}

func (s *Session) sendText(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat  string `json:"chat"`
		Text  string `json:"text"`
		Reply *Reply `json:"reply"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, perr := parseChat(p.Chat)
	if perr != nil {
		return nil, perr
	}
	if e := checkText(p.Text, true); e != nil {
		return nil, e
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ci, pe := contextFor(cli, chat, p.Reply)
	if pe != nil {
		return nil, pe
	}
	msg := &waE2E.Message{Conversation: proto.String(p.Text)}
	if ci != nil {
		msg = &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String(p.Text), ContextInfo: ci}}
	}
	return s.send(cli, chat, msg, sendTimeout)
}

var voiceMime = regexp.MustCompile(`(?i)ogg|opus`)

type fileParams struct {
	Chat     string `json:"chat"`
	Path     string `json:"path"`
	Kind     string `json:"kind"` // image | video | audio | document
	Mime     string `json:"mime"`
	FileName string `json:"fileName"`
	Caption  string `json:"caption"`
	Voice    *bool  `json:"voice"` // audio: a voice note (default: when the mime is ogg/opus)
	Reply    *Reply `json:"reply"`
}

// fileMessage builds the message for an uploaded file. Pure, so it is tested without WhatsApp.
func fileMessage(p fileParams, up whatsmeow.UploadResponse, ci *waE2E.ContextInfo) *waE2E.Message {
	caption := func() *string {
		if strings.TrimSpace(p.Caption) == "" {
			return nil
		}
		return proto.String(p.Caption)
	}
	switch p.Kind {
	case "image":
		return &waE2E.Message{ImageMessage: &waE2E.ImageMessage{URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength), Mimetype: proto.String(p.Mime), Caption: caption(), ContextInfo: ci}}
	case "video":
		return &waE2E.Message{VideoMessage: &waE2E.VideoMessage{URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength), Mimetype: proto.String(p.Mime), Caption: caption(), ContextInfo: ci}}
	case "audio":
		voice := voiceMime.MatchString(p.Mime)
		if p.Voice != nil {
			voice = *p.Voice
		}
		mime := p.Mime
		if voice {
			mime = "audio/ogg; codecs=opus" // what a voice note is made of: it shows the little play bar
		}
		return &waE2E.Message{AudioMessage: &waE2E.AudioMessage{URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength), Mimetype: proto.String(mime), PTT: proto.Bool(voice), ContextInfo: ci}}
	default:
		name := cleanName(p.FileName)
		if name == "" {
			name = cleanName(filepath.Base(p.Path))
		}
		return &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength), Mimetype: proto.String(p.Mime), FileName: proto.String(name), Title: proto.String(name), Caption: caption(), ContextInfo: ci}}
	}
}

var uploadType = map[string]whatsmeow.MediaType{"image": whatsmeow.MediaImage, "video": whatsmeow.MediaVideo, "audio": whatsmeow.MediaAudio, "document": whatsmeow.MediaDocument}

func (s *Session) sendFile(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[fileParams](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	mt, ok := uploadType[p.Kind]
	if !ok {
		return nil, perr(codeBadRequest, "kind must be image, video, audio or document")
	}
	if strings.TrimSpace(p.Mime) == "" {
		return nil, perr(codeBadRequest, "mime is required")
	}
	if e := checkText(p.Caption, false); e != nil {
		return nil, e
	}
	if !filepath.IsAbs(p.Path) {
		return nil, perr(codeBadRequest, "path must be absolute")
	}
	st, err := os.Stat(p.Path)
	if err != nil || !st.Mode().IsRegular() {
		return nil, perr(codeNotFound, "the file is not there")
	}
	if st.Size() == 0 {
		return nil, perr(codeBadRequest, "the file is empty")
	}
	if st.Size() > maxFileOut {
		return nil, perr(codeTooLarge, "the file is over %d MB", maxFileOut/1024/1024)
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ci, pe := contextFor(cli, chat, p.Reply)
	if pe != nil {
		return nil, pe
	}
	data, err := os.ReadFile(p.Path)
	if err != nil {
		return nil, perr(codeNotFound, "the file could not be read")
	}
	ctx, cancel := context.WithTimeout(s.root, fileTimeout)
	up, err := cli.Upload(ctx, data, mt)
	cancel()
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, perr(codeTimeout, "the upload took too long")
		}
		return nil, perr(codeFailed, "WhatsApp did not take the file")
	}
	return s.send(cli, chat, fileMessage(p, up, ci), sendTimeout)
}

func (s *Session) sendPoll(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat            string   `json:"chat"`
		Name            string   `json:"name"`
		Options         []string `json:"options"`
		SelectableCount int      `json:"selectableCount"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	name, opts, count, pe := checkPoll(p.Name, p.Options, p.SelectableCount)
	if pe != nil {
		return nil, pe
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	return s.send(cli, chat, cli.BuildPollCreation(name, opts, count), sendTimeout)
}

// checkPoll: a question, 2 to 12 different options, and how many may be picked (1 to all).
func checkPoll(name string, options []string, selectable int) (string, []string, int, *ProtoError) {
	name = strings.TrimSpace(name)
	opts := make([]string, 0, len(options))
	seen := map[string]bool{}
	for _, o := range options {
		o = strings.TrimSpace(o)
		if o == "" {
			continue
		}
		if seen[o] {
			return "", nil, 0, perr(codeBadRequest, "poll options must be different")
		}
		seen[o] = true
		opts = append(opts, o)
	}
	if name == "" || len(opts) < 2 || len(opts) > maxPollOptions {
		return "", nil, 0, perr(codeBadRequest, "a poll needs a question and 2 to %d options", maxPollOptions)
	}
	if selectable < 1 {
		selectable = 1
	}
	if selectable > len(opts) {
		selectable = len(opts)
	}
	return name, opts, selectable, nil
}

// ---------- what happens to messages that exist ----------

type target struct {
	ID     string `json:"id"`
	FromMe bool   `json:"fromMe"`
	Author string `json:"author"` // as in Reply
}

func (s *Session) react(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat   string `json:"chat"`
		Target target `json:"target"`
		Emoji  string `json:"emoji"` // "" takes the reaction back
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	if p.Target.ID == "" {
		return nil, perr(codeBadRequest, "target.id is required")
	}
	if utf8.RuneCountInString(p.Emoji) > 16 {
		return nil, perr(codeBadRequest, "emoji is too long")
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	sender, pe := writerOf(cli, chat, p.Target.FromMe, p.Target.Author)
	if pe != nil {
		return nil, pe
	}
	return s.send(cli, chat, cli.BuildReaction(chat, sender, p.Target.ID, p.Emoji), actionTimeout)
}

func (s *Session) edit(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat   string `json:"chat"`
		Target string `json:"target"`
		Text   string `json:"text"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	if p.Target == "" {
		return nil, perr(codeBadRequest, "target is required")
	}
	if e := checkText(p.Text, true); e != nil {
		return nil, e
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	return s.send(cli, chat, cli.BuildEdit(chat, p.Target, &waE2E.Message{Conversation: proto.String(p.Text)}), actionTimeout)
}

func (s *Session) revoke(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat   string `json:"chat"`
		Target string `json:"target"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	if p.Target == "" {
		return nil, perr(codeBadRequest, "target is required")
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	return s.send(cli, chat, cli.BuildRevoke(chat, types.EmptyJID, p.Target), actionTimeout)
}

func (s *Session) markRead(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat   string   `json:"chat"`
		IDs    []string `json:"ids"`
		Author string   `json:"author"` // in a group: who wrote them, one person per call
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	ids := make([]string, 0, len(p.IDs))
	for _, id := range p.IDs {
		if id != "" && len(ids) < maxReadIDs {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil, perr(codeBadRequest, "ids is empty")
	}
	sender := types.EmptyJID
	if isGroup(chat) {
		if sender, pe = parseAuthor(p.Author); pe != nil {
			return nil, pe
		}
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.root, actionTimeout)
	defer cancel()
	if err := cli.MarkRead(ctx, ids, time.Now(), chat, sender); err != nil {
		return nil, perr(codeFailed, "WhatsApp did not take the read mark: %v", err)
	}
	return nil, nil
}

func (s *Session) presence(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat  string `json:"chat"`
		State string `json:"state"` // composing | recording | paused
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	state, media := types.ChatPresenceComposing, types.ChatPresenceMediaText
	switch p.State {
	case "composing":
	case "recording":
		media = types.ChatPresenceMediaAudio
	case "paused":
		state = types.ChatPresencePaused
	default:
		return nil, perr(codeBadRequest, "state must be composing, recording or paused")
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.root, actionTimeout)
	defer cancel()
	if err := cli.SendChatPresence(ctx, chat, state, media); err != nil {
		return nil, perr(codeFailed, "could not send the presence: %v", err)
	}
	return nil, nil
}

// ---------- files that arrived ----------

type DownloadResult struct {
	Path string `json:"path"`
	Size int64  `json:"size"`
	Mime string `json:"mime"`
}

// downloadable reads a media ref (from a message event) back into the part whatsmeow downloads.
func downloadable(ref string) (whatsmeow.DownloadableMessage, string, uint64, *ProtoError) {
	b, err := base64.StdEncoding.DecodeString(ref)
	if err != nil || len(b) == 0 {
		return nil, "", 0, perr(codeBadRequest, "ref is not a media reference")
	}
	var m waE2E.Message
	if err := proto.Unmarshal(b, &m); err != nil {
		return nil, "", 0, perr(codeBadRequest, "ref is not a media reference")
	}
	switch {
	case m.GetImageMessage() != nil:
		v := m.GetImageMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	case m.GetVideoMessage() != nil:
		v := m.GetVideoMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	case m.GetPtvMessage() != nil:
		v := m.GetPtvMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	case m.GetAudioMessage() != nil:
		v := m.GetAudioMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	case m.GetStickerMessage() != nil:
		v := m.GetStickerMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	case m.GetDocumentMessage() != nil:
		v := m.GetDocumentMessage()
		return v, v.GetMimetype(), v.GetFileLength(), nil
	}
	return nil, "", 0, perr(codeBadRequest, "ref holds no file")
}

// download writes a received file to the path the core gives (0600), only when whole and within maxBytes.
// Errors never carry the library's own text: it can hold the file's signed address.
func (s *Session) download(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Ref      string `json:"ref"`
		Path     string `json:"path"`
		MaxBytes int64  `json:"maxBytes"`
	}](raw)
	if err != nil {
		return nil, err
	}
	msg, mime, declared, pe := downloadable(p.Ref)
	if pe != nil {
		return nil, pe
	}
	if !filepath.IsAbs(p.Path) {
		return nil, perr(codeBadRequest, "path must be absolute")
	}
	if p.MaxBytes > 0 && declared > uint64(p.MaxBytes) {
		return nil, perr(codeTooLarge, "the file is over the limit")
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.root, downloadTimeout)
	defer cancel()
	// The declared length is the sender's word: the ceiling holds while the bytes are written (download.go).
	size, err := fetchCapped(p.Path, p.MaxBytes, cancel, func(f whatsmeow.File) error {
		err := cli.DownloadToFile(ctx, msg, f)
		if err == nil {
			return nil
		}
		var pe *ProtoError
		var he whatsmeow.DownloadHTTPError
		switch {
		case errors.As(err, &pe), errors.Is(err, errOverLimit):
			return err
		case errors.As(err, &he) && (he.StatusCode == 404 || he.StatusCode == 410):
			return perr(codeMediaExpired, "WhatsApp no longer has that file")
		case errors.Is(err, context.DeadlineExceeded):
			return perr(codeTimeout, "the download took too long")
		}
		s.log.Warnf("a file could not be downloaded (%T)", err)
		return perr(codeFailed, "the file could not be downloaded")
	})
	if err != nil {
		return nil, err
	}
	return DownloadResult{Path: p.Path, Size: size, Mime: mime}, nil
}

// ---------- history, phones and names ----------

// requestHistory asks the phone for messages older than `before`; they arrive later as message events
// with live false (and a "history" event of type ON_DEMAND). The phone decides how many (at most 50).
func (s *Session) requestHistory(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat   string `json:"chat"`
		Before struct {
			ID     string `json:"id"`
			FromMe bool   `json:"fromMe"`
			At     int64  `json:"at"`
		} `json:"before"`
		Count int `json:"count"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	if p.Before.ID == "" || p.Before.At <= 0 {
		return nil, perr(codeBadRequest, "before needs the oldest known message's id and at")
	}
	count := p.Count
	if count < 1 || count > maxHistory {
		count = maxHistory
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	info := &types.MessageInfo{MessageSource: types.MessageSource{Chat: chat, IsFromMe: p.Before.FromMe}, ID: p.Before.ID, Timestamp: time.UnixMilli(p.Before.At)}
	ctx, cancel := context.WithTimeout(s.root, actionTimeout)
	defer cancel()
	if _, err := cli.SendPeerMessage(ctx, cli.BuildHistorySyncRequest(info, count)); err != nil {
		return nil, perr(codeFailed, "the phone did not take the request: %v", err)
	}
	return nil, nil
}

type PhoneResult struct {
	Exists bool   `json:"exists"`
	Chat   string `json:"chat,omitempty"`
	Phone  string `json:"phone,omitempty"`
}

func (s *Session) checkPhone(_ context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Phone string `json:"phone"`
	}](raw)
	if err != nil {
		return nil, err
	}
	d := onlyDigits(p.Phone)
	if len(d) < 7 || len(d) > 20 {
		return nil, perr(codeBadRequest, "phone must be the full international number")
	}
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.root, 15*time.Second)
	defer cancel()
	res, err := cli.IsOnWhatsApp(ctx, []string{"+" + d})
	if err != nil {
		return nil, perr(codeFailed, "could not check that number: %v", err)
	}
	for _, r := range res {
		if r.IsIn {
			chat := canonical(lidResolver{ctx: s.root, dev: cli.Store}, r.JID, r.PhoneNumber)
			return PhoneResult{Exists: true, Chat: chat.String(), Phone: phoneOf(chat)}, nil
		}
	}
	return PhoneResult{Exists: false}, nil
}

type Contact struct {
	Chat         string `json:"chat"`
	Phone        string `json:"phone,omitempty"`
	Name         string `json:"name,omitempty"`
	PushName     string `json:"pushName,omitempty"`
	BusinessName string `json:"businessName,omitempty"`
}

func contactOf(r resolver, jid types.JID, c types.ContactInfo) Contact {
	chat := canonical(r, jid, types.EmptyJID)
	name := c.FullName
	if name == "" {
		name = c.FirstName
	}
	return Contact{Chat: chat.String(), Phone: phoneOf(chat), Name: name, PushName: c.PushName, BusinessName: c.BusinessName}
}

// storeDevice: the linked device's stores (names and ids live in the database: no connection needed).
func (s *Session) storeDevice(ctx context.Context) (*store.Device, error) {
	s.mu.Lock()
	cli := s.cli
	s.mu.Unlock()
	if cli != nil && cli.Store.ID != nil {
		return cli.Store, nil
	}
	dev, err := s.db.GetFirstDevice(ctx)
	if err != nil {
		return nil, perr(codeFailed, "could not read the session database: %v", err)
	}
	if dev.ID == nil {
		return nil, perr(codeNotLinked, "no number is linked")
	}
	return dev, nil
}

func (s *Session) contacts(ctx context.Context, _ json.RawMessage) (any, error) {
	dev, err := s.storeDevice(ctx)
	if err != nil {
		return nil, err
	}
	all, err := dev.Contacts.GetAllContacts(ctx)
	if err != nil {
		return nil, perr(codeFailed, "could not read the contacts: %v", err)
	}
	r := lidResolver{ctx: s.root, dev: dev}
	byChat := map[string]Contact{}
	for jid, c := range all {
		if !isPerson(jid) {
			continue
		}
		ct := contactOf(r, jid, c)
		// A person known by both ids: the phone id's entry wins, the other only fills gaps.
		if old, ok := byChat[ct.Chat]; ok {
			if old.Name == "" {
				old.Name = ct.Name
			}
			if old.PushName == "" {
				old.PushName = ct.PushName
			}
			if old.BusinessName == "" {
				old.BusinessName = ct.BusinessName
			}
			ct = old
		}
		byChat[ct.Chat] = ct
	}
	out := make([]Contact, 0, len(byChat))
	for _, c := range byChat {
		out = append(out, c)
	}
	return map[string]any{"contacts": out}, nil
}

func (s *Session) contactOne(ctx context.Context, raw json.RawMessage) (any, error) {
	p, err := decode[struct {
		Chat string `json:"chat"`
	}](raw)
	if err != nil {
		return nil, err
	}
	chat, pe := parseChat(p.Chat)
	if pe != nil {
		return nil, pe
	}
	if !isPerson(chat) {
		return nil, perr(codeUnsupportedChat, "a group is not a contact")
	}
	dev, err := s.storeDevice(ctx)
	if err != nil {
		return nil, err
	}
	c, err := dev.Contacts.GetContact(ctx, chat)
	if err != nil {
		return nil, perr(codeFailed, "could not read the contact: %v", err)
	}
	if !c.Found && chat.Server == types.DefaultUserServer {
		// The name may be kept under the hidden id.
		if lid, err := dev.LIDs.GetLIDForPN(ctx, chat); err == nil && !lid.IsEmpty() {
			if c2, err := dev.Contacts.GetContact(ctx, lid); err == nil && c2.Found {
				c = c2
			}
		}
	}
	if !c.Found {
		return map[string]any{"contact": nil}, nil
	}
	ct := contactOf(lidResolver{ctx: s.root, dev: dev}, chat, c)
	return map[string]any{"contact": ct}, nil
}

type Group struct {
	Chat string `json:"chat"`
	Name string `json:"name,omitempty"`
}

// groupsOf: the groups a person can write or read in. A community itself is not one: its groups are.
func groupsOf(all []*types.GroupInfo) []Group {
	out := make([]Group, 0, len(all))
	for _, g := range all {
		if g == nil || !isGroup(g.JID) || g.IsParent {
			continue
		}
		out = append(out, Group{Chat: g.JID.ToNonAD().String(), Name: label(g.Name)})
	}
	return out
}

// groups asks WhatsApp for the groups this number is in, with their names.
func (s *Session) groups(context.Context, json.RawMessage) (any, error) {
	cli, err := s.live()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.root, actionTimeout)
	defer cancel()
	all, err := cli.GetJoinedGroups(ctx)
	if err != nil {
		return nil, perr(codeFailed, "could not read the groups: %v", err)
	}
	return map[string]any{"groups": groupsOf(all)}, nil
}
