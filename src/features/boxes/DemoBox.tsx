/**
 * "Open a sample surprise box" (ws-herobox, demo build only): the real opener over a read-only sample from the demo store.
 * Nothing is granted, opened or scored; the title and teaser say it is a sample.
 * ws-boxtypes: while the box waits, arrows switch between the box types, so every type can be tried.
 */
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { BOX_DESIGNS, type BoxDesign, type BoxesApi, type MyBox } from '../../api/boxes'
import { BOX_RENDERER } from './renderer'
import { GIFT_DESIGNS } from './variants'
import { demoBoxes, demoSampleOpen, DEMO_SAMPLE_BOX } from '../../api/demoBoxes'
import { IconBtn } from '../../components/ui/kit'
import { BoxOpener } from './BoxOpener'
import { campaignLook } from './stage'
import { boxTypeLabel } from './labels'
import './boxes.css'

export default function DemoBoxOpener({ onClose }: { onClose: () => void }) {
  const look = useMemo(() => campaignLook({ color: 'spark', name: 'GiveMitz' }), [])
  const api = useMemo<BoxesApi>(() => ({ ...demoBoxes, open: async () => demoSampleOpen() }), [])
  const list = BOX_RENDERER === 'gift' ? GIFT_DESIGNS : BOX_DESIGNS
  const [design, setDesign] = useState<BoxDesign>(list[0])
  const i = list.indexOf(design), n = list.length
  const go = (d: number) => setDesign(list[(i + d + n) % n])
  const box: MyBox = { grantId: 'demo-sample', design, title: DEMO_SAMPLE_BOX.title, teaser: DEMO_SAMPLE_BOX.teaser, state: 'sealed', grantedAt: new Date().toISOString(), openedAt: null, content: null, prizeState: null }
  const chooser = (
    <>
      <IconBtn onClick={() => go(-1)} label="סוג התיבה הקודם"><ChevronRight aria-hidden="true" /></IconBtn>
      <span className="bx-op__choose-name" aria-live="polite">{boxTypeLabel(design)} <small>{i + 1}/{n}</small></span>
      <IconBtn onClick={() => go(1)} label="סוג התיבה הבא"><ChevronLeft aria-hidden="true" /></IconBtn>
    </>
  )
  // no key: the opener stays mounted while the type changes, so keyboard focus stays on the arrow just pressed
  return <BoxOpener api={api} campaignId="demo" profileId="demo-sample" box={box} look={look} onClose={onClose} onOpened={() => {}} chooser={chooser} />
}
