import { SvgXml } from 'react-native-svg';
import { glyphs, type IconKey } from './icons';

/** A Reicon glyph from the shared icon map, drawn in the colour around it. Filled marks an active or selected state. */
export function Icon({ name, size = 24, color, filled = false }: { name: IconKey; size?: number; color: string; filled?: boolean }) {
  const glyph = glyphs[name][filled ? 'filled' : 'outline'];
  return (
    <SvgXml
      xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">${glyph}</svg>`}
      width={size}
      height={size}
      color={color}
    />
  );
}

/** Lets every React Native Paper component take an icon key, such as `icon="homework"`. */
export const paperIcon = ({ name, size, color }: { name: string; size: number; color?: string }) =>
  name in glyphs ? <Icon name={name as IconKey} size={size} color={color ?? '#000000'} /> : null;
