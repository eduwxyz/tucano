import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useStore } from '../app/Store';
import { ConnectorView } from '../core/ConnectorViews';
import { Icon, Icons, IconTile, SoftButton } from '../ui/Design';
import { t } from '../ui/L10n';
import { alpha, body, useTheme } from '../ui/Theme';
import { ServerPage } from './Artifacts';

/**
 * The views of connectors' tools under a reply: the question before a connector's first one, then a card
 * that opens it. Nothing when the server says there is nothing to show. (ConnectorViews.swift)
 */
export function ConnectorViewStrip({ ids }: { ids: string[] }) {
  const store = useStore();
  const [shown, setShown] = useState<ConnectorView[]>([]);
  const [opened, setOpened] = useState<ConnectorView | null>(null);
  const key = ids.join(' ');
  // Decided on one card, or on another device, every card of that connector follows.
  const decided = store.connectors.map((c) => (c.views != null ? `${c.id}:${c.views.on}:${c.views.domains.join(' ')}` : '')).join('|');
  useEffect(() => {
    let gone = false;
    void Promise.all(key.split(' ').map((id) => store.request('connectorView', { id, brief: true }).then((j) => ConnectorView.read(j), () => null))).then((all) => {
      if (!gone) setShown(all.filter((v): v is ConnectorView => v != null));
    });
    return () => {
      gone = true;
    };
  }, [store, key, decided]);

  const cards = ConnectorView.cards(shown);
  if (cards.length === 0) return null;
  return (
    <>
      <View style={{ alignSelf: 'stretch', gap: 8 }}>
        {cards.map((v) => (v.asking ? <Asking key={v.id} view={v} /> : <ViewCard key={v.id} view={v} open={() => setOpened(v)} />))}
      </View>
      {opened != null ? <ServerPage url={ConnectorView.page(opened, store.server.origin)} title={opened.name} onDismiss={() => setOpened(null)} /> : null}
    </>
  );
}

function ViewCard({ view, open }: { view: ConnectorView; open: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ width: '100%', maxWidth: 300, borderRadius: 20, overflow: 'hidden', backgroundColor: T.panel, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <IconTile icon={Icons.Web} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.text }]}>{view.name}</Text>
        <Text style={[body(12), { color: T.text3 }]}>{t('Tela interativa')}</Text>
      </View>
      <Icon name={Icons.OpenInNew} size={20} color={T.text3} />
    </Pressable>
  );
}

/** Whose page it is and where it goes. Nothing of it runs until the yes. */
function Asking({ view }: { view: ConnectorView }) {
  const store = useStore();
  const T = useTheme();
  const decide = (on: boolean) => store.launch(() => store.setConnectorViews(view.connectorId, on, on ? view.id : null));
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 20, padding: 16, gap: 10 }}>
      <Text style={[body(15, 'semibold'), { color: T.text }]}>{t('%@ pode mostrar este resultado numa tela interativa', view.name)}</Text>
      <Text style={[body(13), { color: T.text2 }]}>
        {t('É uma página feita por %@, que roda separada do Tucano. O que ela quiser mudar ou enviar pelo conector pede a sua confirmação antes. A resposta vale pra todas as telas de %@.', view.name, view.name)}
      </Text>
      {view.domains.length > 0 ? (
        <Text style={[body(13), { color: T.text2 }]}>{t('Ela carrega código ou dados de: %@. O que ela mostra pode ser enviado pra lá.', view.domains.join(', '))}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <SoftButton title={t('Deixar só o texto')} style={{ flex: 1 }} onClick={() => decide(false)} />
        <SoftButton title={t('Mostrar telas')} style={{ flex: 1 }} color={T.action} text="#ffffff" onClick={() => decide(true)} />
      </View>
    </View>
  );
}
