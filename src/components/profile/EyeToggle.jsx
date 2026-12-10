import { T } from '../../constants/theme'
import AppIcon from '../ui/AppIcon'

export default function EyeToggle({ show, onToggle }) {
    return (
        <button type="button" onClick={onToggle}
            className="text-[18px] transition-colors inline-flex items-center justify-center"
            style={{ color: show ? T.primary : T.textMuted, lineHeight: 1 }}>
            <AppIcon name={show ? 'visibility' : 'visibility_off'} />
        </button>
    )
}
