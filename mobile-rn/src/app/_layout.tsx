import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Newsreader_400Regular,
  Newsreader_500Medium,
} from '@expo-google-fonts/newsreader';
import { useFonts } from 'expo-font';

import { BackgroundCanvas } from '@/components/BackgroundCanvas';
import { TopChrome } from '@/components/TopChrome';
import { useTheme } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Newsreader_400Regular,
    Newsreader_500Medium,
  });
  const { colors } = useTheme();

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  // Loading gate: text never renders in a fallback font.
  if (!loaded) {
    return null;
  }

  return (
    <View style={styles.root}>
      <BackgroundCanvas colors={colors} />
      <Slot />
      <TopChrome />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
