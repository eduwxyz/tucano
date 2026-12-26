package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

type mapResolver map[string]types.JID

func (m mapResolver) PNForLID(lid types.JID) (types.JID, bool) {
	pn, ok := m[lid.User]
	return pn, ok
}

var (
	alice    = types.NewJID("5511911112222", types.DefaultUserServer)
	aliceLID = types.NewJID("123456789012345", types.HiddenUserServer)
	me       = self{PN: types.NewJID("5511900000000", types.DefaultUserServer), LID: types.NewJID("999888777666555", types.HiddenUserServer)}
	when     = time.UnixMilli(1_765_000_000_000)
)

func msgEvent(chat types.JID, fromMe bool, m *waE2E.Message) *events.Message {
	return &events.Message{
		Info: types.MessageInfo{
			MessageSource: types.MessageSource{Chat: chat, Sender: chat, IsFromMe: fromMe},
			ID:            "MSG1",
			PushName:      "Alice",
			Timestamp:     when,
		},
		Message: m,
	}
}

func asJSON(t *testing.T, v any) map[string]any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestTextMessage(t *testing.T) {
	n := &normalizer{me: me}
	ev, ok := n.normalize(msgEvent(alice, false, &waE2E.Message{Conversation: proto.String("oi")}), true, types.EmptyJID).(*MessageEvent)
	if !ok {
		t.Fatal("expected a message event")
	}
	got := asJSON(t, ev)
	want := map[string]any{"event": "message", "id": "MSG1", "chat": "5511911112222@s.whatsapp.net", "phone": "5511911112222", "fromMe": false, "ours": false, "pushName": "Alice", "at": float64(when.UnixMilli()), "live": true, "content": map[string]any{"type": "text", "text": "oi"}}
	for k, v := range want {
		if b1, _ := json.Marshal(got[k]); string(b1) != mustJSON(v) {
			t.Errorf("%s = %s, want %s", k, b1, mustJSON(v))
		}
	}
	if _, has := got["quoted"]; has {
		t.Error("no quote expected")
	}
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func TestFromPhoneIsReportedAndOursIsMarked(t *testing.T) {
	sent := newRecentSet(10)
	sent.add("MINE")
	n := &normalizer{me: me, ours: sent.has}
	e := msgEvent(alice, true, &waE2E.Message{Conversation: proto.String("answered by hand")})
	ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent)
	if !ev.FromMe || ev.Ours || ev.PushName != "" {
		t.Fatalf("from the phone: fromMe=%v ours=%v pushName=%q", ev.FromMe, ev.Ours, ev.PushName)
	}
	e.Info.ID = "MINE"
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); !ev.Ours {
		t.Fatal("a message this program sent is ours")
	}
}

func TestLIDChatBecomesPhone(t *testing.T) {
	// The alt id WhatsApp sends along wins.
	n := &normalizer{me: me}
	e := msgEvent(aliceLID, false, &waE2E.Message{Conversation: proto.String("x")})
	e.Info.SenderAlt = alice
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Chat != alice.String() || ev.Phone != alice.User {
		t.Fatalf("chat %s phone %s", ev.Chat, ev.Phone)
	}
	// Then the stored mapping.
	e.Info.SenderAlt = types.EmptyJID
	n.r = mapResolver{aliceLID.User: alice}
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Chat != alice.String() {
		t.Fatalf("chat %s", ev.Chat)
	}
	// Unknown: the LID stays, with no phone.
	n.r = mapResolver{}
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Chat != aliceLID.String() || ev.Phone != "" {
		t.Fatalf("chat %s phone %s", ev.Chat, ev.Phone)
	}
	// From me: the recipient's alt.
	e.Info.IsFromMe = true
	e.Info.RecipientAlt = alice
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Chat != alice.String() {
		t.Fatalf("chat %s", ev.Chat)
	}
}

func TestBroadcastsStatusAndChannelsAreIgnored(t *testing.T) {
	n := &normalizer{me: me}
	for _, chat := range []types.JID{types.StatusBroadcastJID, types.NewJID("1234", types.BroadcastServer), types.NewJID("1234", types.NewsletterServer)} {
		e := msgEvent(chat, false, &waE2E.Message{Conversation: proto.String("x")})
		e.Info.IsGroup = chat.Server == types.BroadcastServer // whatsmeow says so of a broadcast list
		if ev := n.normalize(e, true, types.EmptyJID); ev != nil {
			t.Errorf("%s: expected nothing, got %T", chat, ev)
		}
		react := msgEvent(chat, false, &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Key: &waCommon.MessageKey{ID: proto.String("T")}, Text: proto.String("👍")}})
		if ev := n.normalize(react, true, types.EmptyJID); ev != nil {
			t.Errorf("%s reaction: expected nothing", chat)
		}
	}
}

var family = types.NewJID("120363000000000000", types.GroupServer)

func groupEvent(sender types.JID, m *waE2E.Message) *events.Message {
	e := msgEvent(family, false, m)
	e.Info.IsGroup, e.Info.Sender = true, sender
	return e
}

func TestGroupMessageSaysWhoWroteIt(t *testing.T) {
	n := &normalizer{me: me, r: mapResolver{aliceLID.User: alice}}
	e := groupEvent(aliceLID, &waE2E.Message{Conversation: proto.String("oi")})
	e.Info.PushName = "Ali\nce"
	ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent)
	if ev.Chat != family.String() || ev.Phone != "" || ev.MentionsMe {
		t.Fatalf("event %+v", ev)
	}
	// The id stays as it came, to answer with; the phone is found; a name can't break a line.
	if a := ev.Author; a == nil || a.ID != aliceLID.String() || a.Phone != alice.User || a.Name != "Ali ce" {
		t.Fatalf("author %+v", ev.Author)
	}
	// The name saved on the phone wins.
	n.name = func(j types.JID) string {
		if j == alice {
			return "Alice Souza"
		}
		return ""
	}
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Author.Name != "Alice Souza" {
		t.Fatalf("author %+v", ev.Author)
	}
	// This number's own has no author, and one that names nobody is not reported.
	e.Info.IsFromMe = true
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); ev.Author != nil || !ev.FromMe {
		t.Fatalf("event %+v", ev)
	}
	e.Info.IsFromMe, e.Info.Sender = false, types.EmptyJID
	if ev := n.normalize(e, true, types.EmptyJID); ev != nil {
		t.Fatalf("expected nothing, got %+v", ev)
	}
}

func TestGroupMentions(t *testing.T) {
	n := &normalizer{me: me, name: func(j types.JID) string {
		if me.is(j) {
			return "Loja"
		}
		return ""
	}}
	stranger := types.NewJID("777666555444333", types.HiddenUserServer)
	text := "@" + me.LID.User + " fala com @" + alice.User + ", não com @" + stranger.User + " nem @" + alice.User + "9"
	m := &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String(text), ContextInfo: &waE2E.ContextInfo{MentionedJID: []string{me.LID.String(), alice.String(), stranger.String(), "nonsense"}}}}
	ev := n.normalize(groupEvent(alice, m), true, types.EmptyJID).(*MessageEvent)
	if !ev.MentionsMe || ev.Content.Text != "@Loja fala com @"+alice.User+", não com @"+stranger.User+" nem @"+alice.User+"9" {
		t.Fatalf("mentionsMe=%v text=%q", ev.MentionsMe, ev.Content.Text)
	}
	m.ExtendedTextMessage.ContextInfo.MentionedJID = []string{alice.String()}
	if ev := n.normalize(groupEvent(alice, m), true, types.EmptyJID).(*MessageEvent); ev.MentionsMe {
		t.Fatal("someone else was mentioned")
	}
}

func TestGroupChangesSayWhoDidThem(t *testing.T) {
	n := &normalizer{me: me}
	react := groupEvent(alice, &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Key: &waCommon.MessageKey{ID: proto.String("T")}, Text: proto.String("👍")}})
	ev := n.normalize(react, true, types.EmptyJID).(*ChangeEvent)
	if ev.Chat != family.String() || ev.Author == nil || ev.Author.ID != alice.String() || ev.Author.Name != "Alice" {
		t.Fatalf("change %+v author %+v", ev, ev.Author)
	}
}

func TestGroupCommandsNeedTheAuthor(t *testing.T) {
	if j, pe := parseChat(family.String()); pe != nil || j != family {
		t.Fatalf("a group is a chat: %v %v", j, pe)
	}
	if j, pe := writerOf(nil, family, false, aliceLID.String()); pe != nil || j != aliceLID {
		t.Fatalf("author %v %v", j, pe)
	}
	for _, bad := range []string{"", family.String(), "x"} {
		if _, pe := writerOf(nil, family, false, bad); pe == nil || pe.Code != codeBadRequest {
			t.Errorf("author %q: expected a bad request", bad)
		}
	}
	if j, pe := writerOf(nil, alice, false, ""); pe != nil || j != alice {
		t.Fatalf("one-to-one: %v %v", j, pe)
	}
}

func TestGroupsLeavesOutCommunities(t *testing.T) {
	community := &types.GroupInfo{JID: types.NewJID("120363000000000009", types.GroupServer)}
	community.IsParent = true
	group := &types.GroupInfo{JID: family}
	group.Name = "Família\u2028"
	if got := groupsOf([]*types.GroupInfo{community, nil, group}); len(got) != 1 || got[0] != (Group{Chat: family.String(), Name: "Família"}) {
		t.Fatalf("groups %+v", got)
	}
}

func TestMediaAndQuote(t *testing.T) {
	n := &normalizer{me: me}
	img := &waE2E.ImageMessage{
		Mimetype: proto.String("image/png"), FileLength: proto.Uint64(2048), Caption: proto.String(" look "),
		DirectPath: proto.String("/v/t62/x"), MediaKey: []byte{1, 2, 3}, FileEncSHA256: []byte{4}, FileSHA256: []byte{5},
		JPEGThumbnail: []byte("thumb"),
		ContextInfo: &waE2E.ContextInfo{
			StanzaID:      proto.String("Q1"),
			Participant:   proto.String(me.PN.String()),
			QuotedMessage: &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{FileName: proto.String("../../etc/report.pdf"), Mimetype: proto.String("application/pdf")}},
		},
	}
	ev := n.normalize(msgEvent(alice, false, &waE2E.Message{ImageMessage: img}), true, types.EmptyJID).(*MessageEvent)
	c := ev.Content
	if c.Type != "image" || c.Text != "look" || c.Media == nil || c.Media.Kind != "image" || c.Media.Mime != "image/png" || c.Media.Size == nil || *c.Media.Size != 2048 {
		t.Fatalf("content %+v media %+v", c, c.Media)
	}
	if c.Media.Ref == "" {
		t.Fatal("a media ref is expected")
	}
	if ev.Quoted == nil || ev.Quoted.ID != "Q1" || !ev.Quoted.FromMe || ev.Quoted.Sender != me.PN.User {
		t.Fatalf("quoted %+v", ev.Quoted)
	}
	if q := ev.Quoted.Content; q == nil || q.Type != "document" || q.Media.FileName != "report.pdf" || q.Media.Ref != "" {
		t.Fatalf("quoted content %+v", ev.Quoted.Content)
	}

	// The ref goes back into a downloadable part without the thumbnail, the caption or the context.
	d, mime, size, pe := downloadable(c.Media.Ref)
	if pe != nil || mime != "image/png" || size != 2048 {
		t.Fatalf("downloadable: %v %s %d", pe, mime, size)
	}
	back := d.(*waE2E.ImageMessage)
	if back.GetDirectPath() != "/v/t62/x" || string(back.GetMediaKey()) != string([]byte{1, 2, 3}) || back.JPEGThumbnail != nil || back.ContextInfo != nil || back.Caption != nil {
		t.Fatalf("ref keeps the wrong fields: %+v", back)
	}
	if _, _, _, pe := downloadable("not base64!"); pe == nil || pe.Code != codeBadRequest {
		t.Fatal("a bad ref is a bad request")
	}
	// The original message was not touched by the stripping.
	if img.JPEGThumbnail == nil || img.ContextInfo == nil {
		t.Fatal("mediaRef must work on a copy")
	}
}

func TestContentKinds(t *testing.T) {
	cases := []struct {
		m    *waE2E.Message
		want string
	}{
		{&waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String("link https://x")}}, "text"},
		{&waE2E.Message{VideoMessage: &waE2E.VideoMessage{Seconds: proto.Uint32(3)}}, "video"},
		{&waE2E.Message{PtvMessage: &waE2E.VideoMessage{}}, "video"},
		{&waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true)}}, "audio"},
		{&waE2E.Message{StickerMessage: &waE2E.StickerMessage{}}, "sticker"},
		{&waE2E.Message{LocationMessage: &waE2E.LocationMessage{}}, "location"},
		{&waE2E.Message{ContactMessage: &waE2E.ContactMessage{}}, "contact"},
		{&waE2E.Message{EphemeralMessage: &waE2E.FutureProofMessage{Message: &waE2E.Message{Conversation: proto.String("in a disappearing chat")}}}, "text"},
		{&waE2E.Message{ViewOnceMessageV2: &waE2E.FutureProofMessage{Message: &waE2E.Message{ImageMessage: &waE2E.ImageMessage{}}}}, "image"},
		{&waE2E.Message{DocumentWithCaptionMessage: &waE2E.FutureProofMessage{Message: &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{Caption: proto.String("c")}}}}, "document"},
	}
	for i, c := range cases {
		got := contentOf(c.m, false)
		if got == nil || got.Type != c.want {
			t.Errorf("case %d: got %+v, want %s", i, got, c.want)
		}
	}
	if c := contentOf(&waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true), Mimetype: proto.String("audio/ogg; codecs=opus")}}, false); !c.Media.Voice || c.Media.Mime != "audio/ogg; codecs=opus" {
		t.Errorf("voice note: %+v", c.Media)
	}
	for i, m := range []*waE2E.Message{{}, {Conversation: proto.String("")}, {PollUpdateMessage: &waE2E.PollUpdateMessage{}}, {ExtendedTextMessage: &waE2E.ExtendedTextMessage{}}} {
		if c := contentOf(m, false); c != nil {
			t.Errorf("empty case %d: expected nil, got %+v", i, c)
		}
	}
}

func TestPollCreation(t *testing.T) {
	cli := &whatsmeow.Client{}
	m := cli.BuildPollCreation("Lunch?", []string{"Pizza", " Sushi "}, 1)
	c := contentOf(m, false)
	if c == nil || c.Type != "poll" || c.Poll.Name != "Lunch?" || strings.Join(c.Poll.Options, "|") != "Pizza|Sushi" || c.Poll.SelectableCount != 1 {
		t.Fatalf("poll %+v", c)
	}
	v4 := &waE2E.Message{PollCreationMessageV4: &waE2E.FutureProofMessage{Message: &waE2E.Message{PollCreationMessageV3: &waE2E.PollCreationMessage{Name: proto.String("Q"), Options: []*waE2E.PollCreationMessage_Option{{OptionName: proto.String("a")}, {OptionName: proto.String("b")}}}}}}
	if c := contentOf(v4, false); c == nil || c.Poll.Name != "Q" || len(c.Poll.Options) != 2 {
		t.Fatalf("poll v4 %+v", c)
	}
}

func TestChanges(t *testing.T) {
	sent := newRecentSet(10)
	n := &normalizer{me: me, ours: sent.has}

	react := msgEvent(alice, false, &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Key: &waCommon.MessageKey{ID: proto.String("T1")}, Text: proto.String("")}})
	ch := n.normalize(react, true, types.EmptyJID).(*ChangeEvent)
	got := asJSON(t, ch)
	if got["kind"] != "reaction" || got["target"] != "T1" || got["emoji"] != "" || got["chat"] != alice.String() {
		t.Fatalf("reaction taken back: %v", got)
	}
	if _, has := got["emoji"]; !has {
		t.Fatal("an emptied reaction must still carry emoji: \"\"")
	}

	revoke := msgEvent(alice, true, &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_REVOKE.Enum(), Key: &waCommon.MessageKey{ID: proto.String("T2")}}})
	if ch := n.normalize(revoke, true, types.EmptyJID).(*ChangeEvent); ch.Kind != "delete" || ch.Target != "T2" || !ch.FromMe {
		t.Fatalf("delete %+v", ch)
	}

	edit := msgEvent(alice, false, &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: &waCommon.MessageKey{ID: proto.String("T3")}, EditedMessage: &waE2E.Message{Conversation: proto.String("fixed")}, TimestampMS: proto.Int64(42)}})
	if ch := n.normalize(edit, true, types.EmptyJID).(*ChangeEvent); ch.Kind != "edit" || ch.Content.Text != "fixed" || ch.At != 42 {
		t.Fatalf("edit %+v", ch)
	}

	// Changes this program made, and changes found in history, are not reported.
	sent.add(revoke.Info.ID)
	if n.normalize(revoke, true, types.EmptyJID) != nil {
		t.Fatal("our own delete is known already")
	}
	if n.normalize(edit, false, types.EmptyJID) != nil {
		t.Fatal("history carries no changes")
	}
	// Other protocol messages are nothing.
	other := msgEvent(alice, false, &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_EPHEMERAL_SETTING.Enum(), Key: &waCommon.MessageKey{ID: proto.String("T4")}}})
	if n.normalize(other, true, types.EmptyJID) != nil {
		t.Fatal("ephemeral setting is not a change")
	}
}

func TestHistoryAndOffline(t *testing.T) {
	n := &normalizer{me: me, offline: true}
	e := msgEvent(aliceLID, false, &waE2E.Message{Conversation: proto.String("old")})
	ev := n.normalize(e, false, alice).(*MessageEvent)
	if ev.Live || ev.Offline || ev.Chat != alice.String() {
		t.Fatalf("history: live=%v offline=%v chat=%s", ev.Live, ev.Offline, ev.Chat)
	}
	if ev := n.normalize(e, true, types.EmptyJID).(*MessageEvent); !ev.Live || !ev.Offline {
		t.Fatal("a live message during the backlog is offline")
	}
}

func TestParseChat(t *testing.T) {
	ok := map[string]string{
		"5511911112222":                   "5511911112222@s.whatsapp.net",
		"+5511911112222":                  "5511911112222@s.whatsapp.net",
		"5511911112222@s.whatsapp.net":    "5511911112222@s.whatsapp.net",
		"5511911112222:12@s.whatsapp.net": "5511911112222@s.whatsapp.net",
		"123456789012345@lid":             "123456789012345@lid",
		"120363000000000000@g.us":         "120363000000000000@g.us",
	}
	for in, want := range ok {
		j, pe := parseChat(in)
		if pe != nil || j.String() != want {
			t.Errorf("%s: %v %v", in, j, pe)
		}
	}
	bad := map[string]string{
		"":                 codeBadRequest,
		"status@broadcast": codeUnsupportedChat,
		"1234@newsletter":  codeUnsupportedChat,
	}
	for in, code := range bad {
		if _, pe := parseChat(in); pe == nil || pe.Code != code {
			t.Errorf("%q: expected %s, got %v", in, code, pe)
		}
	}
}

func TestCleanName(t *testing.T) {
	cases := map[string]string{
		"../../etc/passwd":       "passwd",
		`C:\Users\x\evil.exe`:    "evil.exe",
		"a\x00b\nc.txt":          "abc.txt",
		"  spaced.pdf  ":         "spaced.pdf",
		strings.Repeat("é", 200): strings.Repeat("é", 120),
	}
	for in, want := range cases {
		if got := cleanName(in); got != want {
			t.Errorf("cleanName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRecentSet(t *testing.T) {
	r := newRecentSet(2)
	r.add("a")
	r.add("b")
	r.add("a")
	r.add("c")
	if r.has("a") || !r.has("b") || !r.has("c") {
		t.Fatal("keeps only the last n")
	}
}
