import { useEffect, useState } from 'react';
import { finishShowcase, openWhenClear, POPUP_SHOWCASE, startShowcase, useShowcaseTurn } from '../lib/devShowcase';
import { NewYearScreen } from './NewYearCelebration';
import { PlatinumCelebration } from './PlatinumCelebration';
import { ReleaseNotesSheet } from './ReleaseNotesSheet';
import { SmoothModal } from './SmoothModal';

/**
 * Development only. Starts the pop-up showcase once Home is up, and stands in for the pop-ups that are normally
 * triggered by something rare (a Platinum purchase, midnight on New Year's Eve, a new store build).
 */
export function DevPopupShowcase() {
  useEffect(() => { startShowcase(); }, []);
  const platinum = useShowcaseTurn('platinum');
  const newYear = useShowcaseTurn('newyear');
  const update = useShowcaseTurn('update');
  const [shown, setShown] = useState<'platinum' | 'newyear' | 'update' | null>(null);

  useEffect(() => platinum ? openWhenClear('platinum', () => setShown('platinum')) : undefined, [platinum]);
  useEffect(() => newYear ? openWhenClear('newyear', () => setShown('newyear')) : undefined, [newYear]);
  useEffect(() => update ? openWhenClear('update', () => setShown('update')) : undefined, [update]);

  const close = (step: 'platinum' | 'newyear' | 'update') => { setShown(null); finishShowcase(step); };
  if (!POPUP_SHOWCASE) return null;
  return <>
    <PlatinumCelebration visible={shown === 'platinum'} onClose={() => close('platinum')} />
    <SmoothModal motion="screen" visible={shown === 'newyear'} onRequestClose={() => close('newyear')}>
      {shown === 'newyear' ? <NewYearScreen year={new Date().getFullYear() + 1} eventTitle="Rooftop NYE" timeZone="Pacific/Auckland" onClose={() => close('newyear')} /> : null}
    </SmoothModal>
    <ReleaseNotesSheet visible={shown === 'update'} title="What’s new"
      notes={['Voice to drink: say your order and it lands at the bar', 'Price market now covers Australia', 'Share your Platinum card and the top pourers podium', 'Smoother animations everywhere']}
      critical={false} busy={false} error={false} onUpdate={() => close('update')} onLater={() => close('update')} />
  </>;
}
