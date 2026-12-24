import { test, expect } from '@playwright/test'
import { PERMISSIONS_POLICY } from '../../scripts/security-headers'

/**
 * קול המנחה מקצה לקצה בדפדפן: המיקרופון (מדומה) של המנחה, דרך ממסר שמחליף כאן את Cloudflare, ועד עוצמת הקול אצל המאזין.
 * הממסר בנוי משני חיבורי WebRTC רגילים, אז הקוד שלנו (media.ts) רץ בלי שום שינוי. הדף מוגש עם כותרת ההרשאות של האתר האמיתי.
 * זה לא בודק את Cloudflare עצמו.
 */
// מיקרופון מדומה: בכרום בדגלי הפעלה, בפיירפוקס בהעדפות. ל-WebKit של Playwright אין מיקרופון מדומה, ולכן שם הבדיקה לא רצה (לא נבדק).
const ENGINE = process.env.E2E_BROWSER ?? 'chromium'
if (ENGINE === 'firefox') test.use({ launchOptions: { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.autoplay.default': 0, 'media.autoplay.block-webaudio': false } } })
else if (ENGINE === 'chromium') test.use({ launchOptions: { ...(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {}), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] })
test('המיקרופון של המנחה נשמע אצל המאזין, והשתקה משתיקה', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'אותו קוד בכל רוחב')
  test.skip(ENGINE === 'webkit', 'אין מיקרופון מדומה ב-WebKit של Playwright')
  await page.route('**/voice-check', (r) => r.fulfill({ contentType: 'text/html', headers: { 'permissions-policy': PERMISSIONS_POLICY }, body: '<!doctype html><title>x</title>' }))
  await page.goto('/voice-check')
  const out = await page.evaluate(async () => {
    const { HostMedia, ListenerMedia } = await import('/src/features/quiz/media.ts' as string)
    const gathered = (pc: RTCPeerConnection) => new Promise<void>((ok) => { if (pc.iceGatheringState === 'complete') ok(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && ok(); setTimeout(ok, 4000) })
    const up = new RTCPeerConnection(), down = new RTCPeerConnection()
    let track: MediaStreamTrack | null = null, offer = ''
    up.ontrack = (e) => { track = e.track }
    const server = {
      async publish(sdp: string) { offer = sdp; await up.setRemoteDescription({ type: 'offer', sdp }); await up.setLocalDescription(await up.createAnswer()); await gathered(up); return { answerSdp: up.localDescription!.sdp } },
      async listen() { down.addTransceiver(track!, { direction: 'sendonly' }); await down.setLocalDescription(await down.createOffer()); await gathered(down); return { sessionId: 's', offerSdp: down.localDescription!.sdp, mids: { audio: '0' } } },
      async answer(_s: string, sdp: string) { await down.setRemoteDescription({ type: 'answer', sdp }) },
      async closeTracks() {}, async stop() {},
    }
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const peak = async (x: { level(): number }, ms: number) => { let m = 0; for (let t = 0; t < ms; t += 50) { m = Math.max(m, x.level()); await wait(50) } return m }
    const host = new HostMedia(), ear = new ListenerMedia()
    await host.capture('mic')
    const mic = await peak(host, 1500)
    await host.publish(server); await ear.start(server, false)
    for (let i = 0; i < 100 && ear.state !== 'on'; i++) await wait(100)
    const heard = await peak(ear, 3000)
    host.setMic(false); await wait(1200)
    const muted = await peak(ear, 1500)
    host.setMic(true); const again = await peak(ear, 3000)
    const state = ear.state; ear.stop(); await host.stop(server)
    return { mic, state, heard, muted, again, after: ear.state, mono: /stereo=0/.test(offer), rate: /maxaveragebitrate=24000/.test(offer) }
  })
  info.annotations.push({ type: 'voice', description: JSON.stringify(out) })
  expect(out).toMatchObject({ state: 'on', after: 'off', mono: true, rate: true })
  expect(out.mic).toBeGreaterThan(0.02)
  expect(out.heard).toBeGreaterThan(0.02)
  expect(out.muted).toBeLessThan(out.heard / 4)
  expect(out.again).toBeGreaterThan(0.02)
})
