/**
 * Canonical Vigil brand mark — dark squircle with twin rounded vertical pill
 * eyes, matching `web/public/favicon.svg` and the Flutter app icon.
 */
import Svg, { Path, Rect } from 'react-native-svg';

export function VigilLogo({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityLabel="Vigil logo">
      <Path
        d="M60 5 C97 5 115 23 115 60 C115 97 97 115 60 115 C23 115 5 97 5 60 C5 23 23 5 60 5 Z"
        fill="#141517"
        stroke="#26282D"
        strokeWidth={1.5}
      />
      <Rect x={35.5} y={36} width={17} height={44} rx={8.5} fill="#F3F3F3" />
      <Rect x={67.5} y={36} width={17} height={44} rx={8.5} fill="#F3F3F3" />
    </Svg>
  );
}
