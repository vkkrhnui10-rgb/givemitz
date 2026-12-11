/**
 * "Open a sample surprise box" (ws-herobox, demo build only): the real opener over a read-only sample from the demo store.
 * Nothing is granted, opened or scored; the title and teaser say it is a sample.
 */
import { useMemo } from 'react'
import type { BoxesApi, MyBox } from '../../api/boxes'
import { demoBoxes, demoSampleOpen, DEMO_SAMPLE_BOX } from '../../api/demoBoxes'
import { BoxOpener } from './BoxOpener'
import { campaignLook } from './stage'
import './boxes.css'

export default function DemoBoxOpener({ onClose }: { onClose: () => void }) {
  const look = useMemo(() => campaignLook({ color: 'spark', name: 'GiveMitz' }), [])
  const api = useMemo<BoxesApi>(() => ({ ...demoBoxes, open: async () => demoSampleOpen() }), [])
  const box: MyBox = { grantId: 'demo-sample', design: 'gift', title: DEMO_SAMPLE_BOX.title, teaser: DEMO_SAMPLE_BOX.teaser, state: 'sealed', grantedAt: new Date().toISOString(), openedAt: null, content: null, prizeState: null }
  return <BoxOpener api={api} campaignId="demo" profileId="demo-sample" box={box} look={look} onClose={onClose} onOpened={() => {}} />
}
