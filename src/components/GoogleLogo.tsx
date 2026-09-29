import Svg, { Path } from 'react-native-svg';

/** Google's official four-colour "G" mark, kept as vector paths so it stays crisp on every density. */
export function GoogleLogo({ size = 20 }: { size?: number }) {
  return (
    <Svg accessibilityLabel="Google" height={size} role="img" viewBox="0 0 24 24" width={size}>
      <Path d="M21.35 12.04c0-.68-.06-1.34-.17-1.98H12v3.75h5.25a4.49 4.49 0 0 1-1.96 2.93v2.43h3.17c1.85-1.71 2.89-4.22 2.89-7.13Z" fill="#4285F4" />
      <Path d="M12 21.5c2.64 0 4.85-.87 6.46-2.38l-3.17-2.43c-.88.59-2 .94-3.29.94-2.55 0-4.71-1.72-5.48-4.03H3.24v2.51A9.75 9.75 0 0 0 12 21.5Z" fill="#34A853" />
      <Path d="M6.52 13.6A5.86 5.86 0 0 1 6.22 12c0-.56.1-1.1.3-1.6V7.89H3.24A9.76 9.76 0 0 0 2.25 12c0 1.57.38 3.05.99 4.11l3.28-2.51Z" fill="#FBBC05" />
      <Path d="M12 6.37c1.44 0 2.73.49 3.75 1.46l2.81-2.82C16.85 3.42 14.64 2.5 12 2.5a9.75 9.75 0 0 0-8.76 5.39l3.28 2.51C7.29 8.09 9.45 6.37 12 6.37Z" fill="#EA4335" />
    </Svg>
  );
}
