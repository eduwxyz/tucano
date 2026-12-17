import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, Animated, Easing, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { stopReading } from '../app/ReadAloud';
import { Attach } from '../core/Attach';
import { Author } from '../core/Models';
import { useTabShown } from '../app/Nav';
import { Refusal, useStore } from '../app/Store';
import { AgentFace, PersonFace } from '../ui/Components';
import { Field, Icon, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { alpha, body, useTheme } from '../ui/Theme';
import { AnimatedVisibility, DropdownMenu, MenuItem, Spinner, keepInWiki, useHapticFeedback } from './Chat';
import { rememberDictation, type Dictation } from './TalkDictation';

/** A photo ready to go with a message: as the agents get it (a JPEG, base64), and its thumbnail. A file that isn't a photo too, as it is. */
class Picked {
  constructor(
    readonly name: string,
    readonly mime: string,
    /** The bytes, base64 (as they go to the server). */
    readonly data: string,
    /** How many bytes. */
    readonly size: number,
    /** Where the thumbnail is drawn from (a photo's). */
    readonly thumbnail: string | null = null,
  ) {}
}

/** How many bytes a base64 text holds. */
function decodedSize(base64: string): number {
  const pad = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - pad);
}

/** The field: what you type (or say), photos and files, and who you're calling with @. (Composer in Chat.swift) */
export function Composer({ conversationId, thread }: { conversationId: string; thread: string | null }) {
  const store = useStore();
  const T = useTheme();
  const haptic = useHapticFeedback();
  const shownNow = useTabShown();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // What's typed stays with the conversation: leaving and coming back finds it there.
  const saved = store.draft(conversationId, thread);
  const [text, setText] = useState(saved);
  const waitingForDraft = useRef(!store.draftsLoaded);
  useEffect(() => {
    // Restore once, and only if the user has not begun editing.
    if (text) waitingForDraft.current = false;
    if (store.draftsLoaded && waitingForDraft.current) {
      waitingForDraft.current = false;
      if (saved) setText(saved);
    }
  }, [store.draftsLoaded, saved, text]);
  useEffect(() => {
    store.keepDraft(text, conversationId, thread);
  }, [text, conversationId, thread, store]);

  const [images, setImages] = useState<Picked[]>(() => store.offline.draft(conversationId,thread).images);
  const [docs, setDocs] = useState<Picked[]>(() => store.offline.draft(conversationId,thread).docs);
  useEffect(()=>{
    if (store.phase === 'signedOut') return;
    try {store.offline.saveDraft(conversationId,thread,{images,docs})}
    catch {store.problem=t('Não consegui guardar os anexos neste aparelho.')}
  },[store,conversationId,thread,images,docs]); // files that aren't photos, going with the message
  const dictation = rememberDictation();
  const [attach, setAttach] = useState(false);
  const attachAnchor = useRef<ComponentRef<typeof View>>(null);
  const [sending, setSending] = useState<string | null>(null); // a file going up, by name
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set()); // replies handed to the wiki from here
  const [loadingPhotos, setLoadingPhotos] = useState(0); // photos still being read
  const [readingFiles, setReadingFiles] = useState(false);

  // The latest of each, for what finishes later (a send, a file read).
  const latest = useRef({ text, images, docs });
  latest.current = { text, images, docs };

  // Away from the screen (another one over it, another tab), the dictation stops, as leaving it does.
  useEffect(() => {
    if (!shownNow) dictation.stop();
  }, [shownNow, dictation]);

  const canSend = text.trim().length > 0 || images.length > 0 || docs.length > 0;

  const addSticker = async (source: number, name: string) => {
    setAttach(false);
    if (busy || images.length >= 4) return;
    setLoadingPhotos((n) => n + 1);
    try {
      const image = await Image.loadAsync(source);
      const sticker = await ImageManipulator.manipulate(image).resize({ width: 512 }).renderAsync();
      const { base64, uri } = await sticker.saveAsync({ format: SaveFormat.PNG, base64: true });
      if (!base64) throw new Error('Missing PNG data');
      const item = new Picked(name, 'image/png', base64, decodedSize(base64), uri);
      setImages((list) => list.length < 4 ? [...list, item] : list);
    } catch {
      store.problem = t('Não consegui abrir a figurinha.');
    } finally {
      setLoadingPhotos((n) => n - 1);
    }
  };

  // Photos from the phone's photo picker (no permission needed), at most four, as the iPhone's.
  const pickPhotos = async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 4 - images.length, quality: 1, base64: false, exif: false });
    } catch {
      return;
    }
    if (result.canceled || result.assets.length === 0) return;
    const assets = result.assets.slice(0, 4 - images.length);
    setLoadingPhotos((n) => n + assets.length);
    let failed = 0;
    for (const a of assets) {
      const photo = await photoJpeg(a);
      setLoadingPhotos((n) => n - 1);
      if (photo == null) failed++;
      else setImages((list) => [...list, new Picked(photo.name, photo.mime, photo.data, decodedSize(photo.data), a.uri)]);
    }
    if (failed > 0) store.problem = failed === 1 ? t('Não consegui abrir uma das fotos.') : t('Não consegui abrir %lld fotos.', failed);
  };

  // A file that isn't a photo goes with the message, as on the desktop: it shows as an attachment
  // and the agents read what it says. Only one too big for that (the core's Attach) goes up to the
  // server (~/Enviados) and the message says where: an agent with a computer opens it there.
  const pickFiles = async () => {
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    } catch {
      return;
    }
    if (result.canceled || result.assets.length === 0) return;
    setReadingFiles(true);
    try {
      const held = latest.current.docs.map((d) => d.size);
      for (const a of result.assets) {
        const name = a.name.length > 0 ? a.name : (a.uri.split('/').pop() ?? 'arquivo');
        let file: File;
        let bytes: Uint8Array;
        try {
          file = new File(a.uri);
          bytes = await file.bytes();
        } catch {
          store.problem = t('Não consegui ler %@.', name);
          continue;
        }
        if (Attach.withMessage([bytes.length], held)[0] === true) {
          let data: string;
          try {
            data = await file.base64();
          } catch {
            store.problem = t('Não consegui ler %@.', name);
            continue;
          }
          held.push(bytes.length);
          const size = bytes.length;
          setDocs((list) => [...list, new Picked(name, '', data, size)]);
          continue;
        }
        setSending(name);
        try {
          const path = await store.upload(bytes, name);
          const before = latest.current.text.trim();
          const next = (before.length === 0 ? '' : before + '\n') + t('Arquivo enviado: `%@`', path);
          latest.current.text = next;
          setText(next);
        } catch (e) {
          if (e instanceof Refusal) store.problem = e.why;
          else throw e;
        }
      }
    } finally {
      setSending(null);
      setReadingFiles(false);
    }
    try { input.current?.focus(); } catch {}
  };

  const send = () => {
    if (busy || !canSend) return;
    dictation.stop();
    if (!store.enqueue(conversationId, thread, text.trim(), { images, docs })) return;
    haptic.performHapticFeedback('contextClick');
    setText(''); setImages([]); setDocs([]);
    store.keepDraft('',conversationId,thread);
  };

  // The conversation's last word, when it's an agent's finished reply nobody kept yet.
  let keepable = null;
  if (thread == null && text.length === 0 && images.length === 0 && docs.length === 0) {
    const m = store.last(conversationId);
    if (m != null && Author.agentId(m.author) != null && m.run?.status === 'done' && m.text.length > 0 && !kept.has(m.id)) keepable = m;
  }

  // What's typed after the last @, while it's being typed.
  let mentionQuery: string | null = null;
  {
    const at = text.lastIndexOf('@');
    if (at >= 0) {
      const after = text.substring(at + 1);
      mentionQuery = after.includes(' ') || (at > 0 && !/\s/.test(text[at - 1])) ? null : after.toLowerCase();
    }
  }
  const mention = (handle: string) => {
    const at = text.lastIndexOf('@');
    if (at >= 0) setText(text.substring(0, at) + `@${handle} `);
  };

  let placeholder: string;
  {
    const c = store.conversation(conversationId);
    if (c == null) placeholder = t('Mensagem');
    else if (thread != null) placeholder = t('Responder na thread');
    else if (c.isChannel) placeholder = t('Mensagem em #%@', c.name);
    else placeholder = t('Mensagem para %@', store.title(c));
  }

  const attachLabel = t('Anexar');
  const removePhoto = t('Tirar a foto');
  const removeFile = t('Tirar o arquivo');
  const dictateLabel = dictation.listening ? t('Parar de ditar') : t('Ditar');
  const sendLabel = t('Enviar');
  const busy = readingFiles || sending != null || loadingPhotos > 0;
  const attachPulse = pulse(sending != null);
  const micPulse = pulse(dictation.listening);

  let suggestions: ReactNode = null;
  if (mentionQuery != null) {
    const q = mentionQuery;
    const options = store.team.filter((a) => q.length === 0 || a.name.toLowerCase().startsWith(q) || a.handle.toLowerCase().startsWith(q)).slice(0, 6);
    // Someone of the team too, with a server shared by several people: @ana asks Ana.
    const people = store.people.filter((p) => p.id !== store.you && p.handle.length > 0 && (q.length === 0 || p.handle.startsWith(q) || p.name.toLowerCase().startsWith(q))).slice(0, 4);
    suggestions = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
        {options.map((a) => <MentionChip key={`agent-${a.id}`} name={a.name} face={<AgentFace agent={a} size={24} />} onClick={() => mention(a.handle)} />)}
        {people.map((p) => <MentionChip key={`person-${p.id}`} name={p.name} face={<PersonFace person={p} size={24} />} onClick={() => mention(p.handle)} />)}
      </ScrollView>
    );
  } else if (keepable != null) {
    const m = keepable;
    // What to do with the reply that just came: hand it to the wiki.
    suggestions = (
      <View style={{ alignSelf: 'stretch', paddingHorizontal: 12, flexDirection: 'row' }}>
        <Pressable
          onPress={() => { setKept(new Set([...kept, m.id])); keepInWiki(m, store, haptic); }}
          accessibilityRole="button"
          style={{ minHeight: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Icon name={Icons.AutoMirrored.Rounded.LibraryBooks} size={16} color={T.text} />
          <Text style={[body(13, 'semibold'), { color: T.text }]}>{t('Guardar na wiki')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingTop: 10, gap: 10 }}>
      {store.offline.pending.some(p=>p.conversation===conversationId&&p.thread===thread) &&
        <ScrollView style={{maxHeight:136}} keyboardShouldPersistTaps="handled">
        {store.offline.pending.filter(p=>p.conversation===conversationId&&p.thread===thread).map(p=>
          <View key={p.id} style={{paddingHorizontal:16,paddingVertical:8,gap:6,backgroundColor:T.panel}}>
            <Text style={[body(14),{color:T.text}]} numberOfLines={2}>{p.text || p.docs[0]?.name || p.images[0]?.name}</Text>
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:14}}>
              <Text style={[body(13),{color:T.text2}]}>{p.state==='sending'?t('Enviando…'):p.state==='queued'?t('Na fila'):t('Não enviado')}</Text>
              {p.state==='failed'&&<Pressable accessibilityRole="button" onPress={()=>store.retryPending(p)}><Text style={{color:T.accent}}>{t('Tentar novamente')}</Text></Pressable>}
              {p.state!=='sending'&&<Pressable accessibilityRole="button" onPress={()=>Alert.alert(t('Descartar mensagem?'),undefined,[{text:t('Cancelar')},{text:t('Descartar'),onPress:()=>store.removePending(p)}])}><Text style={{color:T.danger}}>{t('Descartar')}</Text></Pressable>}
              {p.state!=='sending'&&!canSend&&!busy&&<Pressable accessibilityRole="button" onPress={()=>{setText(p.text);setImages(p.images);setDocs(p.docs);store.removePending(p)}}><Text style={{color:T.accent}}>{t('Editar')}</Text></Pressable>}
            </View>
          </View>)}</ScrollView>}
      {suggestions}
      {sending != null ? (
        <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Spinner size={14} color={T.text2} />
          <Text style={[body(12), { color: T.text2 }]}>{t('Enviando %@…', sending)}</Text>
        </View>
      ) : null}
      <DictationProblem dictation={dictation} style={{ paddingHorizontal: 16 }} />
      {images.length > 0 || loadingPhotos > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, gap: 8 }}>
          {Array.from({ length: loadingPhotos }, (_, i) => (
            <View key={`loading-${i}`} style={{ width: 56, height: 56, backgroundColor: T.panel, borderRadius: 14, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-end' }}>
              <Spinner size={18} color={T.text3} />
            </View>
          ))}
          {images.map((img, i) => (
            <View key={`photo-${i}`} style={{ width: 62, height: 62 }}>
              {img.thumbnail != null ? (
                <Image source={{ uri: img.thumbnail }} contentFit="cover" style={{ position: 'absolute', left: 0, bottom: 0, width: 56, height: 56, borderRadius: 14 }} />
              ) : null}
              <Pressable
                onPress={() => setImages(images.filter((_, j) => j !== i))}
                accessibilityRole="button"
                accessibilityLabel={removePhoto}
                style={{ position: 'absolute', top: 0, right: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.Close} size={14} color="#ffffff" />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {docs.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, gap: 8 }}>
          {docs.map((doc, i) => (
            <View key={`doc-${i}`} style={{ height: 36, backgroundColor: T.panel, borderRadius: 18, paddingLeft: 11, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name={Icons.AutoMirrored.Rounded.InsertDriveFile} size={16} color={T.text3} />
              <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13, 'semibold'), { color: T.text, maxWidth: 180 }]}>{doc.name}</Text>
              <Pressable
                onPress={() => setDocs(docs.filter((_, j) => j !== i))}
                accessibilityRole="button"
                accessibilityLabel={removeFile}
                style={{ width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.Rounded.Cancel} size={20} color={T.text3} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={{ alignSelf: 'stretch', paddingHorizontal: 12, paddingBottom: 8, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <View ref={attachAnchor} collapsable={false} style={{ paddingBottom: 2 }}>
          <Pressable
            disabled={busy}
            onPress={() => setAttach(true)}
            accessibilityRole="button"
            accessibilityLabel={attachLabel}
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: T.panel, alignItems: 'center', justifyContent: 'center' }}
          >
            <Animated.View style={{ opacity: attachPulse }}>
              <Icon name={sending == null ? Icons.Add : Icons.ArrowUpward} size={22} color={T.text} />
            </Animated.View>
          </Pressable>
          <DropdownMenu expanded={attach} onDismissRequest={() => setAttach(false)} anchor={attachAnchor} corner={16}>
            {images.length < 4 && (
              <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
                <Text style={[body(14, 'semibold'), { color: T.text2 }]}>{t('Figurinhas da Tuca')}</Text>
                <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{ maxWidth: 240 }}>
                  {[
                    { label: 'Tuca', source: require('../../assets/toucan.png'), name: 'tuca.png' },
                    { label: t('Tuca de Natal'), source: require('../../assets/toucan-christmas.png'), name: 'tuca-natal.png' },
                    { label: 'BOM DIA!', source: require('../../assets/stickers/cafe.png'), name: 'tuca-pack-cafe.png' },
                    { label: 'ARRASOU!', source: require('../../assets/stickers/brilho.png'), name: 'tuca-pack-brilho.png' },
                    { label: 'TE AMO!', source: require('../../assets/stickers/amor.png'), name: 'tuca-pack-amor.png' },
                    { label: 'KKKKK', source: require('../../assets/stickers/risos.png'), name: 'tuca-pack-risos.png' },
                    { label: 'DE OLHO', source: require('../../assets/stickers/lupa.png'), name: 'tuca-pack-lupa.png' },
                    { label: 'PARTIU!', source: require('../../assets/stickers/festa.png'), name: 'tuca-pack-festa.png' },
                    { label: 'NO FOCO', source: require('../../assets/stickers/fones.png'), name: 'tuca-pack-fones.png' },
                    { label: 'É NÓIS!', source: require('../../assets/stickers/oculos.png'), name: 'tuca-pack-oculos.png' },
                    { label: 'EITA!', source: require('../../assets/stickers/frio.png'), name: 'tuca-pack-frio.png' },
                    { label: 'HO HO HO!', source: require('../../assets/stickers/natal.png'), name: 'tuca-pack-natal.png' },
                    { label: 'FUI…', source: require('../../assets/stickers/dormir.png'), name: 'tuca-pack-dormir.png' },
                    { label: 'TÁ FEITO!', source: require('../../assets/stickers/ok.png'), name: 'tuca-pack-ok.png' },
                  ].map(({ label, source, name }) => (
                    <Pressable key={name} accessibilityRole="button" accessibilityLabel={label}
                      style={{ padding: 8 }} onPress={() => store.launch(() => addSticker(source, name))}>
                      <Image source={source} style={{ width: 64, height: 64 }} />
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}
            {images.length < 4 && <MenuItem
              title={t('Fotos')}
              icon={Icons.PhotoLibrary}
              onClick={() => {
                setAttach(false);
                store.launch(pickPhotos);
              }}
            />}
            <MenuItem
              title={t('Arquivo')}
              icon={Icons.AutoMirrored.Rounded.InsertDriveFile}
              onClick={() => {
                setAttach(false);
                store.launch(pickFiles);
              }}
            />
          </DropdownMenu>
        </View>
        <View
          style={{
            flex: 1,
            minHeight: 48,
            backgroundColor: T.panel,
            borderRadius: 24,
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 6,
          }}
        >
          {/* The ring while listening, drawn over the edge: Compose's border takes no room (an RN
              border did, and made the field 4 dp taller than the Kotlin's). */}
          {dictation.listening ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 24, borderWidth: 2, borderColor: T.action }} />
          ) : null}
          <Field
            inputRef={input}
            value={text}
            onValueChange={setText}
            placeholder={dictation.listening ? t('Ouvindo…') : placeholder}
            textStyle={body(16)}
            maxLines={6}
            capitalization="sentences"
            testID="composer"
            style={{ flex: 1, alignSelf: 'center', paddingLeft: 16, paddingTop: 13, paddingBottom: 13, maxHeight: 22 * 6 + 26 }}
          />
          {dictation.listening || (text.trim().length === 0 && images.length === 0 && docs.length === 0) ? (
            <Pressable
              onPress={() => { stopReading(); dictation.toggle((said) => setText(said)); }}
              accessibilityRole="button"
              accessibilityLabel={dictateLabel}
              style={{ margin: 5, width: 38, height: 38, borderRadius: 19, backgroundColor: dictation.listening ? T.danger : T.action, alignItems: 'center', justifyContent: 'center' }}
            >
              <Animated.View style={{ opacity: micPulse }}>
                <Icon name={dictation.listening ? Icons.Stop : Icons.Mic} size={20} color="#ffffff" />
              </Animated.View>
            </Pressable>
          ) : null}
          <AnimatedVisibility visible={canSend} kind="scale">
            <Pressable
              onPress={send}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={sendLabel}
              style={{ margin: 5, width: 38, height: 38, borderRadius: 19, backgroundColor: T.action, alignItems: 'center', justifyContent: 'center' }}
            >
              {busy ? <Spinner size={18} color="#ffffff" /> : <Icon name={Icons.ArrowUpward} size={20} color="#ffffff" />}
            </Pressable>
          </AnimatedVisibility>
        </View>
      </View>
    </View>
  );
}

/** A teammate to call with @: their face and name. */
function MentionChip({ name, face, onClick }: { name: string; face: ReactNode; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      style={{ minHeight: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: T.panel, paddingLeft: 6, paddingRight: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}
    >
      {face}
      <Text style={[body(14, 'semibold'), { color: T.text }]}>{name}</Text>
    </Pressable>
  );
}

/** Why the dictation didn't start, and the way to Settings when only they can fix it. */
export function DictationProblem({ dictation, style }: { dictation: Dictation; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const p = dictation.problem;
  if (p == null) return null;
  const close = t('Fechar');
  return (
    <View style={[{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, style]}>
      <Icon name={Icons.MicOff} size={18} color={T.danger} />
      <Text style={[body(12), { color: T.text2, flex: 1 }]}>{p}</Text>
      {dictation.needsSettings ? (
        <Pressable onPress={() => dictation.openSettings()} accessibilityRole="button">
          <Text style={[body(12, 'semibold'), { color: T.actionText }]}>{t('Abrir as Configurações')}</Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => { dictation.problem = null; }}
        accessibilityRole="button"
        accessibilityLabel={close}
        style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={Icons.Cancel} size={14} color={T.text3} />
      </Pressable>
    </View>
  );
}

/**
 * A gentle pulse while something goes on (the iPhone's symbol pulse). A hook: the opacity for an
 * `Animated.View` (1 when off).
 */
export function pulse(on: boolean): Animated.Value {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on) {
      a.setValue(1);
      return;
    }
    const easing = Easing.bezier(0.4, 0, 0.2, 1);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 0.35, duration: 700, easing, useNativeDriver: true }),
        Animated.timing(a, { toValue: 1, duration: 700, easing, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      a.setValue(1);
    };
  }, [on, a]);
  return a;
}

/**
 * A photo as the agents get it: at most 1600 px on its longest side (pixels, at scale 1), a JPEG
 * under the server's 5 MB. Turned the way it was taken (the manipulator reads the EXIF).
 */
export async function photoJpeg(asset: ImagePicker.ImagePickerAsset): Promise<{ name: string; mime: string; data: string } | null> {
  try {
    let image = await ImageManipulator.manipulate(asset.uri).renderAsync();
    const w = image.width;
    const h = image.height;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    if (scale < 1) {
      const smaller = await ImageManipulator.manipulate(image)
        .resize({ width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) })
        .renderAsync();
      image.release();
      image = smaller;
    }
    try {
      for (const quality of [82, 65, 50, 35]) {
        const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality / 100, base64: true });
        const data = out.base64;
        if (data != null && data.length > 0 && decodedSize(data) < 4_500_000) return { name: 'foto.jpg', mime: 'image/jpeg', data };
      }
      return null;
    } finally {
      image.release();
    }
  } catch {
    return null;
  }
}
