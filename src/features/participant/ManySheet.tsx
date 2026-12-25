/** "I said five chapters": how many times, in one tap. Every one of them is still its own report on the server. */
import { useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { Task } from '../../domain/app'
import { Btn, IconBtn, Modal, num } from '../../components/ui/kit'
import './participant.css'

export function ManySheet({ task, max, onSend, onClose }: { task: Task | null; max: number; onSend: (t: Task, n: number) => Promise<void>; onClose: () => void }) {
  const [n, setN] = useState(2)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (task) { setN(Math.min(2, max)); setBusy(false) } }, [task]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => { if (!task || busy) return; setBusy(true); try { await onSend(task, n) } finally { setBusy(false) } }
  return (
    <Modal open={!!task} onClose={onClose} title="כמה פעמים עשיתם?" sub={task?.title} width={400}
      foot={<Btn size="lg" block busy={busy} onClick={() => void go()}>לדווח על <span className="num">{num(n)}</span>{task && <> · <span className="num">+{num(task.points * n)}</span> נקודות</>}</Btn>}>
      <div className="pm">
        <div className="pm__step" role="group" aria-label="כמות">
          <IconBtn label="אחד פחות" disabled={n <= 1} onClick={() => setN(n - 1)}><Minus /></IconBtn>
          <output className="num" aria-live="polite">{num(n)}</output>
          <IconBtn label="אחד יותר" disabled={n >= max} onClick={() => setN(n + 1)}><Plus /></IconBtn>
        </div>
        <div className="pm__q" role="group" aria-label="בחירה מהירה">{[3, 5, 10, 20].filter((x) => x <= max).map((x) => <button key={x} type="button" className="ui-chip num" aria-pressed={n === x} onClick={() => setN(x)}>{x}</button>)}</div>
        {max < 20 && <p className="ui-field__hint">היום אפשר עוד <span className="num">{num(max)}</span>.</p>}
      </div>
    </Modal>
  )
}
