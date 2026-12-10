/**
 * The app's own icons on the web: Ionicons and Material Community Icons, the sets drink2 uses through
 * @expo/vector-icons, drawn from the same font files (cut down to the glyphs below; MIT, see
 * public/fonts/vector-icons-LICENSE.txt). Names are the app's, so an icon here is the icon there.
 */
const IONICONS = {
  "arrow-forward": 0xf133,
  "qr-code-outline": 0xf4fd,
  "wine-outline": 0xf635,
  "aperture-outline": 0xf11f,
  "checkmark-circle": 0xf21e,
  "dice-outline": 0xf2a5,
  "beer-outline": 0xf194,
} as const;
const MATERIAL = { "glass-cocktail": 0xf0356 } as const;

export type AppIconName = keyof typeof IONICONS | keyof typeof MATERIAL;

export function AppIcon({ name, size = 22, className }: { name: AppIconName; size?: number; className?: string }) {
  const material = name in MATERIAL;
  const code = material ? MATERIAL[name as keyof typeof MATERIAL] : IONICONS[name as keyof typeof IONICONS];
  return <span aria-hidden="true" className={`app-icon-glyph ${material ? "app-icon-material" : "app-icon-ion"}${className ? ` ${className}` : ""}`} style={{ fontSize: size }}>{String.fromCodePoint(code)}</span>;
}
