/** The campaign page itself, beside the opening words: on a computer with a phone in front of it, alive and dressed with what the visitor types. */
import { Live, type Still } from './Stage'
import './hero-side.css'

export function HeroSide({ look, phone, pic }: { /** the still shown until the page is ready */ pic?: Still; look: object; phone?: object }) {
  const at = (id: string) => `${window.location.pathname}?stage=${id}#/c/demo`
  return (
    <div className="spl__p">
      <div className="spl__pc"><p aria-hidden="true"><i /><i /><i /></p><div><Live pic={pic} src={at('pc')} width={1440} title="דף הקמפיין במחשב, לדוגמה" look={{ ...look, plain: true, calm: true }} /></div></div>
      <div className="spl__ph"><div><Live pic={pic} src={at('ph')} width={390} tour title="דף הקמפיין בטלפון, לדוגמה" look={{ ...(phone ?? look), plain: true, calm: true }} /></div></div>
      <p className="spl__ex">זה הדף האמיתי. המספרים והמשתתפים לדוגמה.</p>
    </div>
  )
}
