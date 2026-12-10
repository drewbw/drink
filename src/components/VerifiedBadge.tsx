import Svg, { Path } from 'react-native-svg';

export const VERIFIED_BADGE_SIZE = 21;

/** The blue tick: five events or more and at least one friend (the database's list_verified_profiles applies the same rule). */
export function isVerifiedMember(events: number, friends: number) {
  return friends >= 1 && events >= 5;
}

export function VerifiedBadge({ size = VERIFIED_BADGE_SIZE }: { size?: number }) {
  return <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
    <Path fill="#1673E6" d="M8.67 3.96 Q12.00 0.30 15.33 3.96 Q20.27 3.73 20.04 8.67 Q23.70 12.00 20.04 15.33 Q20.27 20.27 15.33 20.04 Q12.00 23.70 8.67 20.04 Q3.73 20.27 3.96 15.33 Q0.30 12.00 3.96 8.67 Q3.73 3.73 8.67 3.96Z" />
    <Path d="m7.85 12 2.72 2.73 5.57-5.59" fill="none" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}
