/** Persisted URLs point to bundled artwork, so every surface works offline. */
export const AVATAR_TEMPLATES = [
  { key: 'olive', name: 'Olive', color: '#E0E8CA', ink: '#536445', face: 'happy' },
  { key: 'peach', name: 'Peach', color: '#F4D6C5', ink: '#9D5943', face: 'sunny' },
  { key: 'blue', name: 'Blue', color: '#D6E6ED', ink: '#4F7184', face: 'cool' },
  { key: 'lilac', name: 'Lilac', color: '#E4DAEF', ink: '#7D628E', face: 'wink' },
  { key: 'lemon', name: 'Lemon', color: '#F1E6B4', ink: '#88742F', face: 'bright' },
] as const;
export const avatarTemplateUri = (key: string) => `drink2-avatar:${key}`;
export function getAvatarTemplate(uri?: string | null) { return AVATAR_TEMPLATES.find((template) => avatarTemplateUri(template.key) === uri); }
