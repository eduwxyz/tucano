import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import type { Agent } from '../core/Models';
import { inPlush } from '../core/Plush';
import {
  VoiceComposerMachine,
  canSendVoiceComposer,
  type VoiceComposerEvent,
  type VoiceComposerSnapshot,
} from '../core/VoiceComposerState';
import { DrawnAgent } from '../ui/Avatars';
import { AgentFace } from '../ui/Components';
import { Icon, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { alpha, body, display, useTheme } from '../ui/Theme';
import { rememberDictation } from './TalkDictation';
import {
  clampHaloScale,
  createInitialSpeakState,
  resolveSelectedAgent,
  resolveSpeakPalette,
  speakCandidateBadgeKey,
  speakStatusKey,
  type SpeakSuggestion,
} from './SpeakSheetModel';

export interface SpeakSheetProps {
  readonly visible?: boolean;
  readonly agents: readonly Agent[];
  readonly pinnedIds?: readonly string[];
  readonly recentAgentIds?: readonly string[];
  readonly initialAgentId?: string | null;
  readonly initialText?: string | null;
  readonly onSuggestRecipient?: (text: string, agents: readonly Agent[]) => SpeakSuggestion;
  readonly onSend: (agent: Agent, text: string) => Promise<boolean> | boolean;
  readonly onCancel: (agent: Agent | null, draftText: string | null) => void;
}

function makeClientMessageId(): string {
  return `voice-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function triggerSendHaptic(): void {
  try {
    if (Platform.OS === 'android') {
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {});
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  } catch {
    // Haptics are optional feedback.
  }
}

/**
 * Modular full-screen "Peça falando" sheet for Android / React Native.
 * Self-contained over `upstream/main`: callers may optionally pass `onSuggestRecipient`
 * later without coupling this screen to routing internals.
 */
export function SpeakSheet({
  visible = true,
  agents,
  pinnedIds = [],
  recentAgentIds = [],
  initialAgentId = null,
  initialText = null,
  onSuggestRecipient,
  onSend,
  onCancel,
}: SpeakSheetProps) {
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const dictation = rememberDictation();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pulse = useRef(new Animated.Value(0)).current;
  const sendingRef = useRef(false);
  const prevVisibleRef = useRef(false);
  const prevListeningRef = useRef(dictation.listening);

  const [state, setState] = useState<VoiceComposerSnapshot>(() =>
    createInitialSpeakState(agents, pinnedIds, recentAgentIds, initialAgentId, initialText),
  );

  const hasProblem = dictation.problem != null;
  const isActivelyListening = dictation.listening && !hasProblem;
  const isOled = T.dark && T.bg.toLowerCase() === '#000000';
  const selectedAgent = useMemo(() => resolveSelectedAgent(agents, state), [agents, state]);
  const palette = useMemo(
    () => resolveSpeakPalette(selectedAgent, T.dark, isOled),
    [selectedAgent, T.dark, isOled],
  );
  const canSend = canSendVoiceComposer(state);

  const dispatch = (event: VoiceComposerEvent) => {
    setState((prev) => VoiceComposerMachine.reduce(prev, event, agents, pinnedIds, recentAgentIds));
  };

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion || !isActivelyListening) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isActivelyListening, reduceMotion, pulse]);

  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!wasVisible && visible) {
      sendingRef.current = false;
      setPickerOpen(false);
      const next = createInitialSpeakState(agents, pinnedIds, recentAgentIds, initialAgentId, initialText);
      setState(next);
      const nextAgent = resolveSelectedAgent(agents, next);
      if (nextAgent != null && !(initialText?.trim())) {
        dictation.toggle((said) => {
          const suggestion = onSuggestRecipient?.(said, agents);
          dispatch({
            type: 'updateTranscript',
            raw: said,
            cleanedText: suggestion?.cleanedText ?? null,
            suggestedAgentId: suggestion?.agentId ?? null,
            isFinal: false,
          });
        });
      }
    } else if (wasVisible && !visible) {
      sendingRef.current = false;
      dictation.stop();
      setPickerOpen(false);
    }
    // Re-hydrate only on visibility edges.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    const wasListening = prevListeningRef.current;
    prevListeningRef.current = dictation.listening;
    if (((wasListening && !dictation.listening) || hasProblem) && state.phase === 'listening') {
      dispatch({
        type: 'updateTranscript',
        raw: state.rawTranscript,
        cleanedText: state.text,
        suggestedAgentId: state.suggestedAgentId,
        isFinal: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dictation.listening, hasProblem, state.phase, state.rawTranscript, state.text, state.suggestedAgentId]);

  useEffect(() => () => {
    sendingRef.current = false;
    dictation.stop();
  }, [dictation]);

  const startDictation = () => {
    dispatch({
      type: 'startListening',
      initialAgentId: state.manualOverride ? state.selectedAgentId : null,
      initialText: state.text.length > 0 ? state.text : null,
    });
    dictation.toggle((said) => {
      const suggestion = onSuggestRecipient?.(said, agents);
      dispatch({
        type: 'updateTranscript',
        raw: said,
        cleanedText: suggestion?.cleanedText ?? null,
        suggestedAgentId: suggestion?.agentId ?? null,
        isFinal: false,
      });
    });
  };

  const toggleDictation = () => {
    if (dictation.listening) {
      dictation.stop();
      dispatch({ type: 'editText', text: state.text });
      return;
    }
    startDictation();
  };

  const handleCancel = () => {
    sendingRef.current = false;
    dictation.stop();
    const trimmed = state.text.trim();
    const next = VoiceComposerMachine.reduce(state, { type: 'cancel' }, agents, pinnedIds, recentAgentIds);
    setState(next);
    onCancel(selectedAgent, next.draftSaved ? trimmed : null);
  };

  const handleSend = async () => {
    if (sendingRef.current || !canSend || selectedAgent == null) return;
    sendingRef.current = true;
    dictation.stop();
    const payload = state.text.trim();
    triggerSendHaptic();
    dispatch({ type: 'confirmSend', clientMessageId: makeClientMessageId() });
    try {
      const ok = await onSend(selectedAgent, payload);
      if (ok) {
        dispatch({ type: 'sendSucceeded' });
      } else {
        dispatch({ type: 'sendFailed', message: t('Não foi possível enviar. Tente de novo.') });
      }
    } catch {
      dispatch({ type: 'sendFailed', message: t('Não foi possível enviar. Tente de novo.') });
    } finally {
      sendingRef.current = false;
    }
  };

  const statusText = t(speakStatusKey(state, dictation.listening, hasProblem));
  const sendLabel =
    state.phase === 'sending'
      ? t('Enviando…')
      : selectedAgent != null && selectedAgent.name.length > 0
        ? t('Enviar para %@', selectedAgent.name)
        : t('Enviar');

  const outerScale = (reduceMotion || !isActivelyListening)
    ? 1
    : pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [
          clampHaloScale(state.audioLevel, false, false, 0.12),
          clampHaloScale(state.audioLevel, true, false, 0.24),
        ],
      });
  const innerScale = (reduceMotion || !isActivelyListening)
    ? 1
    : pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [1, clampHaloScale(state.audioLevel, true, false, 0.12)],
      });

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleCancel}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.root,
          {
            backgroundColor: palette.surfaceHex,
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text
            accessibilityRole="header"
            style={[display(20, 'extrabold'), { color: T.text }]}
          >
            {t('Peça falando')}
          </Text>
          <View
            accessible
            accessibilityLabel={statusText}
            style={[styles.statusBadge, { backgroundColor: alpha(T.panel, 0.9) }]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isActivelyListening ? palette.accentHex : T.text3 },
              ]}
            />
            <Text style={[body(13, 'semibold'), { color: T.text2 }]}>{statusText}</Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.centerContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Mascot stage */}
          <View style={styles.stage}>
            <Animated.View
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.haloOuter,
                {
                  backgroundColor: alpha(palette.accentHex, isActivelyListening ? 0.16 : 0.08),
                  transform: [{ scale: outerScale }],
                },
              ]}
            />
            <Animated.View
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.haloInner,
                {
                  backgroundColor: alpha(palette.accentHex, isActivelyListening ? 0.24 : 0.12),
                  transform: [{ scale: innerScale }],
                },
              ]}
            />

            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {selectedAgent != null && inPlush(selectedAgent) ? (
                <DrawnAgent
                  agent={selectedAgent}
                  live={!reduceMotion}
                  mood={state.phase === 'sending' ? 'thinking' : 'idle'}
                  asks={false}
                  follow={!reduceMotion}
                  style={styles.plushMascot}
                />
              ) : (
                <AgentFace
                  agent={selectedAgent}
                  size={132}
                  working={state.phase === 'sending'}
                />
              )}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dictation.listening ? t('Parar de ouvir') : t('Voltar a ouvir')}
              accessibilityHint={t('Diga o nome e o pedido, como "Nina, escreve o post de sexta"')}
              disabled={state.phase === 'sending' || selectedAgent == null}
              onPress={toggleDictation}
              style={({ pressed }) => [
                styles.micButton,
                {
                  backgroundColor: palette.buttonFillHex,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Icon
                name={dictation.listening ? Icons.Stop : Icons.Mic}
                size={22}
                color={palette.onAccentHex}
              />
            </Pressable>
          </View>

          {/* Editable transcript */}
          <TextInput
            value={state.text}
            onChangeText={(value) => {
              if (dictation.listening) dictation.stop();
              dispatch({ type: 'editText', text: value });
            }}
            placeholder={t('Nina, escreve o post de sexta')}
            placeholderTextColor={T.text3}
            multiline
            editable={state.phase !== 'sending'}
            textAlign="center"
            accessibilityLabel={t('Peça falando')}
            accessibilityHint={t('Toque para editar')}
            style={[display(26, 'extrabold'), styles.transcriptInput, { color: T.text }]}
          />

          <Text style={[body(14, 'medium'), styles.helperText, { color: T.text2 }]}>
            {t('Diga o nome e o pedido, como "Nina, escreve o post de sexta"')}
          </Text>

          {/* Recipient switcher chip */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Mandar para outra pessoa')}
            accessibilityHint={t('Abre a lista de agentes para escolher quem recebe o pedido')}
            disabled={state.phase === 'sending' || state.candidates.length === 0}
            onPress={() => {
              if (dictation.listening) dictation.stop();
              dispatch({ type: 'openRecipientPicker' });
              setPickerOpen(true);
            }}
            style={({ pressed }) => [
              styles.recipientChip,
              {
                backgroundColor: T.panel,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <AgentFace agent={selectedAgent} size={24} />
            </View>
            <Text style={[body(15, 'semibold'), { color: T.text }]}>
              {t('Mandar para outra pessoa')}
            </Text>
            <Icon name={Icons.UnfoldMore} size={18} color={T.text2} />
          </Pressable>

          {/* Error or dictation issue */}
          {dictation.problem != null ? (
            <View style={styles.errorBox}>
              <Text style={[body(14, 'medium'), styles.errorText, { color: T.danger }]}>
                {dictation.problem}
              </Text>
              {dictation.needsSettings ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Abrir configurações')}
                  onPress={() => {
                    if (Platform.OS === 'android' && dictation.settings != null) {
                      dictation.openSettings();
                    } else {
                      void Linking.openSettings().catch(() => {});
                    }
                  }}
                  style={[styles.settingsButton, { backgroundColor: T.panel }]}
                >
                  <Text style={[body(14, 'bold'), { color: T.text }]}>
                    {t('Abrir configurações')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : state.errorMessage != null && state.errorMessage.length > 0 ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[body(14, 'semibold'), styles.errorText, { color: T.danger }]}
            >
              {state.errorMessage}
            </Text>
          ) : null}
        </ScrollView>

        {/* Footer actions */}
        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Cancelar')}
            accessibilityHint={t('Fecha a tela e guarda o texto como rascunho se houver conteúdo')}
            disabled={state.phase === 'sending'}
            onPress={handleCancel}
            style={({ pressed }) => [
              styles.footerButton,
              {
                backgroundColor: alpha(T.panel, 0.92),
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text style={[body(16, 'semibold'), { color: T.text }]}>{t('Cancelar')}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={sendLabel}
            accessibilityHint={t('Confirma e envia o pedido para %@', selectedAgent?.name ?? '')}
            accessibilityState={{ disabled: !canSend, busy: state.phase === 'sending' }}
            disabled={!canSend}
            onPress={() => { void handleSend(); }}
            style={({ pressed }) => [
              styles.footerButton,
              styles.sendButton,
              {
                backgroundColor: palette.buttonFillHex,
                opacity: !canSend && state.phase !== 'sending' ? 0.45 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {state.phase === 'sending' ? (
              <ActivityIndicator size="small" color={palette.onAccentHex} />
            ) : (
              <Icon name={Icons.ArrowUpward} size={18} color={palette.onAccentHex} />
            )}
            <Text
              numberOfLines={1}
              style={[body(16, 'bold'), { color: palette.onAccentHex, flexShrink: 1 }]}
            >
              {sendLabel}
            </Text>
          </Pressable>
        </View>

        {/* Recipient Picker Modal */}
        <Modal
          visible={pickerOpen}
          transparent
          animationType="slide"
          onRequestClose={() => {
            setPickerOpen(false);
            if (state.phase === 'recipientPicker') dispatch({ type: 'closeRecipientPicker' });
          }}
        >
          <View style={styles.pickerBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Fechar')}
              style={[StyleSheet.absoluteFill, styles.pickerScrim]}
              onPress={() => {
                setPickerOpen(false);
                if (state.phase === 'recipientPicker') dispatch({ type: 'closeRecipientPicker' });
              }}
            />
            <View
              style={[
                styles.pickerSheet,
                {
                  backgroundColor: T.panel,
                  paddingBottom: Math.max(insets.bottom, 20),
                },
              ]}
            >
              <View style={styles.pickerHeader}>
                <Text accessibilityRole="header" style={[display(18, 'extrabold'), { color: T.text }]}>
                  {t('Quem recebe este pedido?')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Fechar')}
                  onPress={() => {
                    setPickerOpen(false);
                    if (state.phase === 'recipientPicker') dispatch({ type: 'closeRecipientPicker' });
                  }}
                  style={styles.closeIconButton}
                >
                  <Icon name={Icons.Close} size={22} color={T.text2} />
                </Pressable>
              </View>

              {state.candidates.length === 0 ? (
                <Text style={[body(15, 'medium'), { color: T.text2, paddingVertical: 24, textAlign: 'center' }]}>
                  {t('Sem agentes disponíveis')}
                </Text>
              ) : (
                <ScrollView showsVerticalScrollIndicator={false}>
                  {state.candidates.map((candidate) => {
                    const candidateAgent = agents.find((a) => a.id === candidate.agentId) ?? null;
                    const badgeKey = speakCandidateBadgeKey(candidate);
                    return (
                      <Pressable
                        key={candidate.agentId}
                        accessibilityRole="button"
                        accessibilityLabel={candidate.name}
                        accessibilityState={{ selected: candidate.selected }}
                        onPress={() => {
                          dispatch({ type: 'selectRecipient', agentId: candidate.agentId });
                          setPickerOpen(false);
                        }}
                        style={({ pressed }) => [
                          styles.candidateRow,
                          {
                            borderBottomColor: T.border,
                            opacity: pressed ? 0.7 : 1,
                          },
                        ]}
                      >
                        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                          <AgentFace agent={candidateAgent} size={40} />
                        </View>
                        <View style={styles.candidateText}>
                          <Text style={[body(16, 'semibold'), { color: T.text }]}>
                            {candidate.name}
                          </Text>
                          {badgeKey != null ? (
                            <View style={styles.candidateBadgeRow}>
                              <Icon
                                name={badgeKey === 'Fixado' ? Icons.PushPin : Icons.Schedule}
                                size={12}
                                color={T.text2}
                              />
                              <Text style={[body(12, 'semibold'), { color: T.text2 }]}>
                                {t(badgeKey)}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {candidate.selected ? (
                          <Icon name={Icons.Check} size={22} color={T.text} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  centerContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingVertical: 16,
  },
  stage: {
    width: 204,
    height: 204,
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloOuter: {
    position: 'absolute',
    width: 196,
    height: 196,
    borderRadius: 98,
  },
  haloInner: {
    position: 'absolute',
    width: 162,
    height: 162,
    borderRadius: 81,
  },
  plushMascot: {
    width: 148,
    height: 148,
  },
  micButton: {
    position: 'absolute',
    right: 12,
    bottom: 14,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  transcriptInput: {
    width: '100%',
    minHeight: 72,
    maxHeight: 192,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  helperText: {
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  recipientChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  errorBox: {
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    textAlign: 'center',
  },
  settingsButton: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  footerButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sendButton: {
    flexDirection: 'row',
    gap: 8,
  },
  pickerBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  pickerScrim: {
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  pickerSheet: {
    maxHeight: '72%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  closeIconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  candidateText: {
    flex: 1,
    gap: 2,
  },
  candidateBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
