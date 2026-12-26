package main

// One linked number: the whatsmeow client, its connection state, and what it reports. Every
// decision about access, approvals, limits and storage stays in the core; this only links,
// reconnects, hands over what arrives and does what it is asked.

import (
	"context"
	"runtime/debug"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
)

const (
	stateDisconnected = "disconnected"
	stateConnecting   = "connecting"
	statePairing      = "pairing"
	stateConnected    = "connected"

	reconnectMaxSteps = 30               // whatsmeow waits 2 s × the number of failures: at most 60 s between tries
	offlineWindowMax  = 90 * time.Second // the "offline" mark stops even if WhatsApp never says the backlog is over
	sentKept          = 1000
	pairDisplayName   = "Chrome (Mac OS)" // linking by phone number only accepts a browser WhatsApp knows by name
)

// ---------- events of the connection ----------

type ReadyEvent struct {
	Event     string `json:"event"` // "ready"
	Version   string `json:"version"`
	Whatsmeow string `json:"whatsmeow"`
	Linked    bool   `json:"linked"`
	Phone     string `json:"phone,omitempty"`
}

type QREvent struct {
	Event     string `json:"event"` // "qr"
	Code      string `json:"code"`
	TimeoutMs int64  `json:"timeoutMs"`
}

type PairingCodeEvent struct {
	Event string `json:"event"` // "pairing_code"
	Code  string `json:"code"`
}

type PairedEvent struct {
	Event        string `json:"event"` // "paired"
	Phone        string `json:"phone"`
	LID          string `json:"lid,omitempty"`
	Platform     string `json:"platform,omitempty"`
	BusinessName string `json:"businessName,omitempty"`
}

type ConnectingEvent struct {
	Event string `json:"event"` // "connecting"
}

type ConnectedEvent struct {
	Event    string `json:"event"` // "connected"
	Phone    string `json:"phone"`
	LID      string `json:"lid,omitempty"`
	PushName string `json:"pushName,omitempty"`
}

type DisconnectedEvent struct {
	Event        string `json:"event"` // "disconnected"
	Reason       string `json:"reason"`
	LoggedOut    bool   `json:"loggedOut"`    // the link is over and its keys are gone: only a new QR brings it back
	Reconnecting bool   `json:"reconnecting"` // a temporary drop: this program is already trying again
	Detail       string `json:"detail,omitempty"`
	ExpiresInSec int64  `json:"expiresInSec,omitempty"` // temp_banned: how long WhatsApp said it lasts
}

type HistoryEvent struct {
	Event    string `json:"event"` // "history"
	Type     string `json:"type"`  // WhatsApp's sync type: INITIAL_BOOTSTRAP, RECENT, PUSH_NAME, ON_DEMAND, …
	Chats    int    `json:"chats"`
	Messages int    `json:"messages"`
	Progress uint32 `json:"progress,omitempty"`
}

// ---------- the session ----------

type Session struct {
	root context.Context
	out  *Writer
	log  waLog.Logger
	db   *sqlstore.Container

	mu       sync.Mutex
	cli      *whatsmeow.Client
	state    string
	qrCancel context.CancelFunc

	sent    *recentSet
	offline atomic.Bool
	offGen  atomic.Int64
}

func NewSession(root context.Context, out *Writer, log waLog.Logger, db *sqlstore.Container) *Session {
	return &Session{root: root, out: out, log: log, db: db, state: stateDisconnected, sent: newRecentSet(sentKept)}
}

func (s *Session) emit(v any) {
	if err := s.out.Send(v); err != nil {
		s.log.Warnf("could not write an event: %v", err)
	}
}

func (s *Session) current(cli *whatsmeow.Client) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cli == cli && cli != nil
}

func (s *Session) setState(cli *whatsmeow.Client, state string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cli != cli {
		return false
	}
	s.state = state
	return true
}

// live returns the client when it is connected and logged in.
func (s *Session) live() (*whatsmeow.Client, error) {
	s.mu.Lock()
	cli := s.cli
	s.mu.Unlock()
	if cli == nil || !cli.IsLoggedIn() {
		return nil, perr(codeNotConnected, "the number is not connected")
	}
	return cli, nil
}

// Ready reports what the session database holds, right after start.
func (s *Session) Ready(ctx context.Context) ReadyEvent {
	ev := ReadyEvent{Event: "ready", Version: version, Whatsmeow: whatsmeowVersion()}
	if dev, err := s.db.GetFirstDevice(ctx); err == nil && dev.ID != nil {
		ev.Linked, ev.Phone = true, dev.ID.User
	}
	return ev
}

// ---------- connect, disconnect, logout ----------

type ConnectResult struct {
	Linked  bool   `json:"linked"`  // the database already held a link (no QR needed)
	Started bool   `json:"started"` // a connection is now being made (false: already on, or onlyLinked with no link)
	State   string `json:"state"`
}

// Connect starts the connection. Not linked yet: QR codes (or one pairing code, with phone) follow
// as events. onlyLinked: the app is starting, so a number that never finished linking stays quiet.
func (s *Session) Connect(phone string, onlyLinked bool) (ConnectResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cli != nil && s.state != stateDisconnected {
		return ConnectResult{Linked: s.cli.Store.ID != nil, Started: false, State: s.state}, nil
	}
	dev, err := s.db.GetFirstDevice(s.root)
	if err != nil {
		return ConnectResult{}, perr(codeFailed, "could not read the session database: %v", err)
	}
	linked := dev.ID != nil
	if !linked && onlyLinked {
		return ConnectResult{Linked: false, Started: false, State: stateDisconnected}, nil
	}
	if s.cli != nil {
		s.dropLocked()
	}
	cli := whatsmeow.NewClient(dev, s.log.Sub("client"))
	cli.EnableAutoReconnect = true
	cli.InitialAutoReconnect = true
	cli.AutoReconnectHook = func(error) bool {
		if cli.AutoReconnectErrors > reconnectMaxSteps {
			cli.AutoReconnectErrors = reconnectMaxSteps
		}
		return true
	}
	cli.AddEventHandler(func(evt any) { s.onEvent(cli, evt) })
	s.cli = cli
	s.state = stateConnecting
	if !linked {
		qctx, cancel := context.WithCancel(s.root)
		s.qrCancel = cancel
		ch, err := cli.GetQRChannel(qctx)
		if err != nil {
			cancel()
			s.cli, s.qrCancel, s.state = nil, nil, stateDisconnected
			return ConnectResult{}, perr(codeFailed, "could not start linking: %v", err)
		}
		go s.watchQR(cli, ch, onlyDigits(phone))
	}
	s.emit(ConnectingEvent{Event: "connecting"})
	go func() {
		defer s.guard(cli, "connecting", true)
		if err := cli.ConnectContext(s.root); err != nil {
			s.log.Warnf("connect failed: %v", err)
			s.fail(cli, "connect_failed", err.Error())
		}
	}()
	return ConnectResult{Linked: linked, Started: true, State: stateConnecting}, nil
}

// dropLocked closes the current client and forgets it. s.mu must be held.
func (s *Session) dropLocked() {
	if s.qrCancel != nil {
		s.qrCancel()
		s.qrCancel = nil
	}
	if cli := s.cli; cli != nil {
		s.cli = nil
		go func() {
			defer s.guard(cli, "closing a connection", false)
			cli.RemoveEventHandlers()
			cli.Disconnect()
		}()
	}
	s.state = stateDisconnected
}

// guard, deferred at the top of a goroutine, turns a panic in it into a log line and, with end, the end of
// cli's connection (the core hears "disconnected") instead of the whole program going down.
func (s *Session) guard(cli *whatsmeow.Client, what string, end bool) {
	r := recover()
	if r == nil {
		return
	}
	s.log.Errorf("panic while %s: %v\n%s", what, r, debug.Stack())
	if end {
		s.fail(cli, "connect_failed", what+" failed inside the WhatsApp program")
	}
}

// fail ends the connection attempt of cli with a reason the core can read.
func (s *Session) fail(cli *whatsmeow.Client, reason, detail string) {
	s.mu.Lock()
	if s.cli != cli {
		s.mu.Unlock()
		return
	}
	s.dropLocked()
	s.mu.Unlock()
	s.emit(DisconnectedEvent{Event: "disconnected", Reason: reason, Detail: detail})
}

// ended: WhatsApp itself ended the connection for good (logout, replaced, banned, outdated).
func (s *Session) ended(cli *whatsmeow.Client, ev DisconnectedEvent) {
	s.mu.Lock()
	if s.cli != cli {
		s.mu.Unlock()
		return
	}
	s.dropLocked()
	s.mu.Unlock()
	ev.Event = "disconnected"
	s.emit(ev)
}

// Disconnect closes the connection and keeps the link.
func (s *Session) Disconnect() {
	s.mu.Lock()
	had := s.cli != nil
	s.dropLocked()
	s.mu.Unlock()
	if had {
		s.emit(DisconnectedEvent{Event: "disconnected", Reason: "requested"})
	}
}

type LogoutResult struct {
	Told bool `json:"told"` // WhatsApp was told (the phone drops it from its linked devices); false: only the keys here were erased
}

// Logout unlinks the number: WhatsApp drops it from the phone's devices and the keys here are erased.
func (s *Session) Logout(ctx context.Context) (LogoutResult, error) {
	s.mu.Lock()
	cli := s.cli
	s.mu.Unlock()
	told := false
	if cli != nil && cli.Store.ID != nil && cli.IsLoggedIn() {
		lctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		err := cli.Logout(lctx)
		cancel()
		if err == nil {
			told = true
		} else {
			s.log.Warnf("logout request failed, erasing the keys anyway: %v", err)
		}
	}
	s.mu.Lock()
	s.dropLocked()
	s.mu.Unlock()
	// Whatever is left in the database (logout failed, or nothing was connected) goes too.
	devs, err := s.db.GetAllDevices(ctx)
	if err != nil {
		return LogoutResult{}, perr(codeFailed, "could not read the session database: %v", err)
	}
	for _, d := range devs {
		if err := d.Delete(ctx); err != nil {
			return LogoutResult{}, perr(codeFailed, "could not erase the link: %v", err)
		}
	}
	s.emit(DisconnectedEvent{Event: "disconnected", Reason: "logged_out", LoggedOut: true, Detail: "requested"})
	return LogoutResult{Told: told}, nil
}

type StatusResult struct {
	State    string `json:"state"`
	Linked   bool   `json:"linked"`
	Phone    string `json:"phone,omitempty"`
	LID      string `json:"lid,omitempty"`
	PushName string `json:"pushName,omitempty"`
}

func (s *Session) Status(ctx context.Context) StatusResult {
	s.mu.Lock()
	cli, state := s.cli, s.state
	s.mu.Unlock()
	out := StatusResult{State: state}
	if cli != nil {
		if cli.Store.ID != nil {
			out.Linked, out.Phone = true, cli.Store.ID.User
			out.LID = cli.Store.GetLID().User
			out.PushName = cli.Store.PushName
		}
		return out
	}
	if dev, err := s.db.GetFirstDevice(ctx); err == nil && dev.ID != nil {
		out.Linked, out.Phone = true, dev.ID.User
	}
	return out
}

// Close ends everything (the program is stopping).
func (s *Session) Close() {
	s.mu.Lock()
	cli := s.cli
	s.cli = nil
	if s.qrCancel != nil {
		s.qrCancel()
		s.qrCancel = nil
	}
	s.state = stateDisconnected
	s.mu.Unlock()
	if cli != nil {
		cli.RemoveEventHandlers()
		cli.Disconnect()
	}
}

// ---------- linking ----------

func onlyDigits(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

// watchQR reads the QR channel until it closes: codes to scan, or (with a phone) one code to type.
func (s *Session) watchQR(cli *whatsmeow.Client, ch <-chan whatsmeow.QRChannelItem, phone string) {
	defer s.guard(cli, "linking", true)
	asked, shown := false, false
	for item := range ch {
		if !s.current(cli) {
			continue // keep draining: whatsmeow closes the channel when it's done
		}
		switch item.Event {
		case whatsmeow.QRChannelEventCode:
			shown = true
			if phone == "" {
				s.setState(cli, statePairing)
				s.emit(QREvent{Event: "qr", Code: item.Code, TimeoutMs: item.Timeout.Milliseconds()})
				continue
			}
			if asked {
				continue
			}
			asked = true
			go func() {
				defer s.guard(cli, "asking for a pairing code", true)
				ctx, cancel := context.WithTimeout(s.root, 30*time.Second)
				defer cancel()
				code, err := cli.PairPhone(ctx, phone, true, whatsmeow.PairClientChrome, pairDisplayName)
				if err != nil {
					s.fail(cli, "pair_failed", err.Error())
					return
				}
				if s.setState(cli, statePairing) {
					s.emit(PairingCodeEvent{Event: "pairing_code", Code: strings.ReplaceAll(code, "-", "")})
				}
			}()
		case whatsmeow.QRChannelSuccess.Event:
			// "connected" follows, after WhatsApp's one restart of the connection.
		case whatsmeow.QRChannelTimeout.Event:
			if !shown {
				s.fail(cli, "connect_failed", "could not reach WhatsApp")
			} else {
				s.fail(cli, "qr_timeout", "no one linked the number in time")
			}
		case whatsmeow.QRChannelClientOutdated.Event:
			s.fail(cli, "client_outdated", "WhatsApp says this version is too old")
		case whatsmeow.QRChannelScannedWithoutMultidevice.Event:
			s.fail(cli, "pair_failed", "the phone scanned without multi-device")
		case whatsmeow.QRChannelEventError:
			detail := "linking failed"
			if item.Error != nil {
				detail = item.Error.Error()
			}
			s.fail(cli, "pair_failed", detail)
		case whatsmeow.QRChannelEventPasskeyRequest, whatsmeow.QRChannelEventPasskeyResponse:
			s.log.Warnf("WhatsApp asked for passkey linking, which this program doesn't do")
		default:
			// err-unexpected-state: the event itself (logged out, banned…) reaches onEvent too.
		}
	}
}

// ---------- events ----------

type lidResolver struct {
	ctx context.Context
	dev *store.Device
}

func (r lidResolver) PNForLID(lid types.JID) (types.JID, bool) {
	if r.dev == nil || r.dev.LIDs == nil {
		return types.EmptyJID, false
	}
	pn, err := r.dev.LIDs.GetPNForLID(r.ctx, lid)
	if err != nil || pn.IsEmpty() {
		return types.EmptyJID, false
	}
	return pn, true
}

func (s *Session) normalizer(cli *whatsmeow.Client) *normalizer {
	me := self{LID: cli.Store.GetLID()}
	if cli.Store.ID != nil {
		me.PN = cli.Store.ID.ToNonAD()
	}
	return &normalizer{r: lidResolver{ctx: s.root, dev: cli.Store}, name: s.namer(cli, me), me: me, ours: s.sent.has, offline: s.offline.Load()}
}

// namer: what a person is called here (the name saved on the phone, a business's, or the one they chose).
func (s *Session) namer(cli *whatsmeow.Client, me self) func(types.JID) string {
	return func(j types.JID) string {
		if me.is(j) {
			return cli.Store.PushName
		}
		if cli.Store.Contacts == nil {
			return ""
		}
		c, err := cli.Store.Contacts.GetContact(s.root, j.ToNonAD())
		if err != nil || !c.Found {
			return ""
		}
		for _, name := range []string{c.FullName, c.FirstName, c.BusinessName, c.PushName} {
			if name != "" {
				return name
			}
		}
		return ""
	}
}

// onEvent: everything whatsmeow reports. A panic here is logged, never fatal.
func (s *Session) onEvent(cli *whatsmeow.Client, evt any) {
	defer func() {
		if r := recover(); r != nil {
			s.log.Errorf("panic handling %T: %v", evt, r)
		}
	}()
	if !s.current(cli) {
		return
	}
	switch e := evt.(type) {
	case *events.PairSuccess:
		s.emit(PairedEvent{Event: "paired", Phone: e.ID.User, LID: e.LID.User, Platform: e.Platform, BusinessName: e.BusinessName})
	case *events.Connected:
		if !s.setState(cli, stateConnected) {
			return
		}
		s.markOffline()
		// Like WhatsApp Web in the background: "unavailable", so the phone keeps its own notifications.
		go func() {
			defer s.guard(cli, "sending the presence", false)
			ctx, cancel := context.WithTimeout(s.root, actionTimeout)
			defer cancel()
			if err := cli.SendPresence(ctx, types.PresenceUnavailable); err != nil {
				s.log.Debugf("could not send the presence: %v", err)
			}
		}()
		ev := ConnectedEvent{Event: "connected", LID: cli.Store.GetLID().User, PushName: cli.Store.PushName}
		if cli.Store.ID != nil {
			ev.Phone = cli.Store.ID.User
		}
		s.emit(ev)
	case *events.OfflineSyncCompleted:
		s.offline.Store(false)
	case *events.Disconnected:
		if cli.Store.ID == nil {
			return // still linking: the QR channel says what happened
		}
		if s.setState(cli, stateConnecting) {
			s.emit(DisconnectedEvent{Event: "disconnected", Reason: "network", Reconnecting: true})
		}
	case *events.LoggedOut:
		// whatsmeow already erased the keys.
		s.ended(cli, DisconnectedEvent{Reason: "logged_out", LoggedOut: true, Detail: e.Reason.String()})
	case *events.StreamReplaced:
		s.ended(cli, DisconnectedEvent{Reason: "replaced", Detail: "the number was opened by another program with the same link"})
	case *events.TemporaryBan:
		s.ended(cli, DisconnectedEvent{Reason: "temp_banned", Detail: e.String(), ExpiresInSec: int64(e.Expire / time.Second)})
	case *events.ClientOutdated:
		s.ended(cli, DisconnectedEvent{Reason: "client_outdated", Detail: "WhatsApp says this version is too old"})
	case *events.ConnectFailure:
		s.ended(cli, DisconnectedEvent{Reason: "connect_failed", Detail: e.Reason.String()})
	case *events.CATRefreshError:
		s.ended(cli, DisconnectedEvent{Reason: "connect_failed", Detail: "auth token refresh failed"})
	case *events.Message:
		if ev := s.normalizer(cli).normalize(e, true, types.EmptyJID); ev != nil {
			s.emit(ev)
		}
	case *events.HistorySync:
		s.history(cli, e)
	case *events.Contact:
		if e.Action == nil || !isPerson(e.JID) {
			return
		}
		name := e.Action.GetFullName()
		if name == "" {
			name = e.Action.GetFirstName()
		}
		s.contact(cli, e.JID, types.EmptyJID, ContactEvent{Name: name})
	case *events.PushName:
		if isPerson(e.JID) && e.NewPushName != "" {
			s.contact(cli, e.JID, e.JIDAlt, ContactEvent{PushName: e.NewPushName})
		}
	case *events.BusinessName:
		if isPerson(e.JID) && e.NewBusinessName != "" {
			s.contact(cli, e.JID, types.EmptyJID, ContactEvent{BusinessName: e.NewBusinessName})
		}
	case *events.JoinedGroup:
		for _, g := range groupsOf([]*types.GroupInfo{&e.GroupInfo}) {
			s.emit(ContactEvent{Event: "contact", Chat: g.Chat, Name: g.Name})
		}
	case *events.GroupInfo:
		if e.Name != nil && isGroup(e.JID) && e.Name.Name != "" {
			s.emit(ContactEvent{Event: "contact", Chat: e.JID.ToNonAD().String(), Name: label(e.Name.Name)})
		}
	case *events.KeepAliveTimeout:
		s.log.Debugf("keepalive timeout (%d errors)", e.ErrorCount)
	}
}

// markOffline: messages that arrive before WhatsApp says the backlog is over are marked offline.
func (s *Session) markOffline() {
	s.offline.Store(true)
	gen := s.offGen.Add(1)
	time.AfterFunc(offlineWindowMax, func() {
		if s.offGen.Load() == gen {
			s.offline.Store(false)
		}
	})
}

func (s *Session) contact(cli *whatsmeow.Client, jid, alt types.JID, ev ContactEvent) {
	chat := canonical(lidResolver{ctx: s.root, dev: cli.Store}, jid, alt)
	ev.Event, ev.Chat, ev.Phone = "contact", chat.String(), phoneOf(chat)
	s.emit(ev)
}

// history: conversations and earlier messages the phone sends (after linking, and on request).
// Kept by the core, but they never wake anyone (live: false).
func (s *Session) history(cli *whatsmeow.Client, e *events.HistorySync) {
	d := e.Data
	if d == nil {
		return
	}
	r := lidResolver{ctx: s.root, dev: cli.Store}
	for _, p := range d.GetPushnames() {
		j, err := types.ParseJID(p.GetID())
		if err != nil || !isPerson(j) || p.GetPushname() == "" {
			continue
		}
		s.contact(cli, j, types.EmptyJID, ContactEvent{PushName: p.GetPushname()})
	}
	n := s.normalizer(cli)
	chats, msgs := 0, 0
	for _, conv := range d.GetConversations() {
		j, err := types.ParseJID(conv.GetID())
		if err != nil || !keepChat(j) {
			continue
		}
		alt, _ := types.ParseJID(conv.GetPnJID())
		chat := canonical(r, j, alt)
		name := conv.GetName()
		if name == "" {
			name = conv.GetDisplayName()
		}
		if isGroup(j) {
			name = label(name)
		}
		ce := ContactEvent{Event: "contact", Chat: chat.String(), Phone: phoneOf(chat), Name: name}
		if ts := conv.GetConversationTimestamp(); ts > 0 {
			ce.LastAt = int64(ts) * 1000
		}
		s.emit(ce)
		chats++
		for _, hm := range conv.GetMessages() {
			wm := hm.GetMessage()
			if wm == nil {
				continue
			}
			evt, err := cli.ParseWebMessage(j, wm)
			if err != nil {
				continue
			}
			if ev, ok := n.normalize(evt, false, alt).(*MessageEvent); ok {
				s.emit(ev)
				msgs++
			}
		}
	}
	s.emit(HistoryEvent{Event: "history", Type: d.GetSyncType().String(), Chats: chats, Messages: msgs, Progress: d.GetProgress()})
}

// ---------- what this program sent ----------

// recentSet remembers the last n message ids this program sent, so their echoes are known as ours.
type recentSet struct {
	mu    sync.Mutex
	n     int
	order []string
	ids   map[string]struct{}
}

func newRecentSet(n int) *recentSet { return &recentSet{n: n, ids: map[string]struct{}{}} }

func (r *recentSet) add(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.ids[id]; ok {
		return
	}
	r.ids[id] = struct{}{}
	r.order = append(r.order, id)
	for len(r.order) > r.n {
		delete(r.ids, r.order[0])
		r.order = r.order[1:]
	}
}

func (r *recentSet) has(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, ok := r.ids[id]
	return ok
}
