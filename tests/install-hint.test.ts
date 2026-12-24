import { describe, expect, it } from 'vitest'
import { installHint, installState, isIOS, isInstalled } from '../src/features/participant/pwa'

/** Task 5 part 2: browsers with no install prompt (iPhone, iPad, Safari, Firefox) get the right how-to, not Chrome's. */
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  // iPadOS Safari asks for the desktop site and says "Macintosh"; only the touch points give it away
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
  firefoxDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
}
const nav = (userAgent: string, maxTouchPoints = 0, standalone?: boolean) => ({ userAgent, maxTouchPoints, standalone })

describe('install how-to by browser', () => {
  it('iPhone, iPad (which says "Macintosh") and Chrome on iPhone: the share button', () => {
    for (const n of [nav(UA.iphone, 5), nav(UA.ipad, 5), nav(UA.chromeIos, 5)]) {
      expect(isIOS(n)).toBe(true)
      expect(installHint(n)).toContain('הוספה למסך הבית')
      expect(installHint(n)).toContain('השיתוף')
      expect(installState(n)).toBe('ios')
    }
  })
  it('a Mac with no touch screen is not an iPad: Safari gets its own how-to, Chrome the Chrome menu', () => {
    expect(isIOS(nav(UA.mac, 0))).toBe(false)
    expect(installHint(nav(UA.mac, 0))).toContain('בספארי במחשב')
    expect(installHint(nav(UA.chromeMac, 0))).toContain('בכרום')
    expect(installState(nav(UA.mac, 0))).toBe('none')
  })
  it('Firefox never gets the Chrome instructions', () => {
    expect(installHint(nav(UA.firefoxDesktop))).not.toContain('בכרום:')
    expect(installHint(nav(UA.firefoxDesktop))).toContain('בפיירפוקס במחשב')
    expect(installHint(nav(UA.firefoxAndroid, 5))).toContain('בפיירפוקס: תפריט')
  })
  it('Chrome on Android with no prompt: the Chrome menu', () => {
    expect(installHint(nav(UA.chromeAndroid, 5))).toContain('בכרום')
  })
  it('opened from the home screen on iPhone (navigator.standalone) counts as installed', () => {
    expect(isInstalled(nav(UA.iphone, 5, true))).toBe(true)
    expect(installState(nav(UA.iphone, 5, true))).toBe('installed')
    expect(isInstalled(nav(UA.iphone, 5))).toBe(false)
  })
})
