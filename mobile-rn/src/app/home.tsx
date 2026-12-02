/**
 * Home screen: greeting, mobile view switcher, panels / usage groups.
 * Copy and values from docs/mobile-rn-ui-inventory/home.md; no network
 * layer in this task — typed fixtures (marked TODO(api)) only.
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { GreetingRow } from '@/components/home/GreetingRow';
import { PanelsGroup } from '@/components/home/PanelsGroup';
import { UsageGroup } from '@/components/home/UsageGroup';
import { ViewSwitcher } from '@/components/home/ViewSwitcher';
import {
  HOME_FIXTURES,
  dateKicker,
  firstNameOf,
  timeOfDayGreeting,
  type HomeView,
} from '@/components/home/fixtures';
import { SectionEntrance } from '@/components/home/motion';

export default function HomeScreen() {
  const [view, setView] = useState<HomeView>('panels');
  const now = new Date();
  const firstName = firstNameOf(HOME_FIXTURES.userDisplayName);
  const greeting = firstName
    ? `${timeOfDayGreeting(now.getHours())}, ${firstName}`
    : timeOfDayGreeting(now.getHours());

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <SectionEntrance delay={40}>
        <GreetingRow
          kicker={dateKicker(now, HOME_FIXTURES.deviceName)}
          greeting={greeting}
          proactivity={HOME_FIXTURES.proactivity}
        />
      </SectionEntrance>
      {/* Mobile view switcher on its own row (home.md §1.5), above the
          section header rows. */}
      <View style={styles.switcherRow}>
        <ViewSwitcher value={view} onChange={setView} />
      </View>
      {view === 'panels' ? (
        <SectionEntrance delay={40}>
          <PanelsGroup />
        </SectionEntrance>
      ) : (
        <SectionEntrance delay={80}>
          <UsageGroup />
        </SectionEntrance>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 112,
    paddingBottom: 48,
  },
  switcherRow: {
    // Own row for the mobile view switcher: keeps the trigger clear of the
    // greeting pill above and the section kicker row below.
    marginBottom: 16,
    zIndex: 10,
  },
});
