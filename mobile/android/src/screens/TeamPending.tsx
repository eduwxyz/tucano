import { Modal, View } from 'react-native';
import { useTheme } from '../ui/Theme';
import { WikiAddMenu, WikiScreen } from './Wiki';
import { FirstAgentFlow } from './StartFirstAgent';

// What the Time tab shows from other parts of the app (the wiki is Wiki.kt's; the first agent, StartFirstAgent.kt's).

/** The Wiki part of the Time tab: WikiScreen(embedded: true) on the iPhone. */
export function TeamWikiPart() {
  return <WikiScreen embedded />;
}

/** The round "+" of the Wiki part: WikiAddMenu on the iPhone. */
export function TeamWikiAdd() {
  return <WikiAddMenu />;
}

/** The Tuca making a new agent with you: FirstAgentFlow, over everything (fullScreenCover on the iPhone). */
export function TeamMeeting({ done }: { done: () => void }) {
  const T = useTheme();
  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={done}>
      <View style={{ flex: 1, backgroundColor: T.bg }}>
        <FirstAgentFlow done={done} />
      </View>
    </Modal>
  );
}
