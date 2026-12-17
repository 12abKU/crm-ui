import { T } from '../../constants/theme'
import { IconMessageCircle, IconPhone } from '@tabler/icons-react'
import AppIcon from '../ui/AppIcon'

const CHANNELS = [
    {
        Icon: IconMessageCircle,
        title: 'Live Chat',
        value: 'Chat with us',
        sub: 'Mon–Fri, 9am–6pm IST',
        action: null,
        actionLabel: 'Coming Soon',
        iconBg: 'rgba(22,163,74,0.14)',
        iconColor: '#16A34A',
        available: false,
    },
    {
        Icon: IconPhone,
        title: 'Phone Support',
        value: '+91 98765 43210',
        sub: 'Available for Enterprise plans',
        action: 'tel:+919876543210',
        actionLabel: 'Call Now',
        iconBg: 'rgba(217,119,6,0.14)',
        iconColor: '#D97706',
        available: true,
    },
]

export default function ContactTab() {
    return (
        <div className="max-w-3xl flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {CHANNELS.map(({ Icon, title, value, sub, action, actionLabel, iconBg, iconColor, available }) => (
                    <div
                        key={title}
                        className="rounded-2xl p-5 flex flex-col gap-3.5 transition-all duration-150"
                        style={{
                            background: T.surface,
                            border: `1px solid ${T.border}`,
                        }}
                    >
                        <div className="flex items-center gap-3">
                            <div
                                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{ background: iconBg }}
                            >
                                <Icon size={20} style={{ color: iconColor }} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-black" style={{ color: T.textPrimary }}>{title}</p>
                                <p className="text-xs font-semibold" style={{ color: iconColor }}>{value}</p>
                                <p className="text-[11px]" style={{ color: T.textMuted }}>{sub}</p>
                            </div>
                        </div>

                        {available && action ? (
                            <a
                                href={action}
                                className="flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold"
                                style={{
                                    background: iconBg,
                                    color: iconColor,
                                    border: `1px solid ${iconColor}25`,
                                    textDecoration: 'none',
                                }}
                            >
                                <Icon size={14} />
                                {actionLabel}
                            </a>
                        ) : (
                            <div
                                className="flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold"
                                style={{
                                    background: T.surfaceHigh,
                                    color: T.textMuted,
                                    border: `1px solid ${T.border}`,
                                }}
                            >
                                <AppIcon name="schedule" className="text-[14px]" />
                                {actionLabel}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    )
}
