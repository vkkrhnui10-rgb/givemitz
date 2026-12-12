/** The name of a box type as the owner sees it (it follows the renderer: gift, chest or the classic drawings). */
import { DESIGN_LABEL, type BoxDesign } from '../../api/boxes'
import { BOX_RENDERER } from './renderer'
import { GIFT_LABEL, HERO_LABEL } from './variants'

export const boxTypeLabel = (d: BoxDesign) => (BOX_RENDERER === 'gift' ? GIFT_LABEL[d] : BOX_RENDERER === 'hero' ? HERO_LABEL[d] : DESIGN_LABEL[d])
