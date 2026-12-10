import { T } from '../../constants/theme'
import AppIcon from './AppIcon'

export default function DeleteIconButton({ onClick, className = '' }) {
    return (
        <button
            onClick={onClick}
            className={`text-[16px] transition-opacity p-1 rounded-lg inline-flex items-center justify-center ${className}`}
            style={{ color: T.textMuted }}
            onMouseEnter={e => { e.currentTarget.style.color = T.error; e.currentTarget.style.background = T.errorDim }}
            onMouseLeave={e => { e.currentTarget.style.color = T.textMuted; e.currentTarget.style.background = 'transparent' }}>
            <AppIcon name="delete" />
        </button>
    )
}
