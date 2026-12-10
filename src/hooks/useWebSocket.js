import { useEffect, useRef } from 'react'
import { Client } from '@stomp/stompjs'
import { WS_BROKER_URL } from '../constants/config'
import { getTokenSessionId, isImpersonatedToken } from '../utils/jwt'

export function useWebSocket(token, onNotification) {
    const clientRef = useRef(null)
    const onNotificationRef = useRef(onNotification)

    useEffect(() => {
        onNotificationRef.current = onNotification
    }, [onNotification])

    useEffect(() => {
        if (!token) {
            if (clientRef.current) {
                clientRef.current.deactivate()
                clientRef.current = null
            }
            return
        }

        const client = new Client({
            brokerURL: WS_BROKER_URL,
            connectHeaders: {
                Authorization: `Bearer ${token}`,
            },
            reconnectDelay: 5000,
            heartbeatIncoming: 4000,
            heartbeatOutgoing: 4000,
            onConnect: () => {
                console.log('WebSocket connected')
                // Subscribe to user notifications
                client.subscribe('/user/queue/notifications', (message) => {
                    if (message.body) {
                        try {
                            const notif = JSON.parse(message.body)
                            if (onNotificationRef.current) {
                                onNotificationRef.current(notif)
                            }
                            // Dispatch custom DOM event for notification bell
                            window.dispatchEvent(new CustomEvent('crm-notification', { detail: notif }))
                        } catch (e) {
                            console.error('Failed to parse WebSocket message', e)
                        }
                    }
                })

                // Subscribe to internal chat messages
                client.subscribe('/user/queue/chat', (message) => {
                    if (message.body) {
                        try {
                            const chatMsg = JSON.parse(message.body)
                            window.dispatchEvent(new CustomEvent('crm-chat', { detail: chatMsg }))
                        } catch (e) {
                            console.error('Failed to parse chat WebSocket message', e)
                        }
                    }
                })

                // Subscribe to WhatsApp updates
                client.subscribe('/topic/whatsapp', (message) => {
                    if (message.body) {
                        try {
                            const msg = JSON.parse(message.body)
                            window.dispatchEvent(new CustomEvent('crm-whatsapp', { detail: msg }))
                        } catch (e) {
                            console.error('Failed to parse WhatsApp WebSocket message', e)
                        }
                    }
                })

                // Subscribe to Email updates
                client.subscribe('/topic/emails', (message) => {
                    if (message.body) {
                        try {
                            const emailMsg = JSON.parse(message.body)
                            window.dispatchEvent(new CustomEvent('crm-email', { detail: emailMsg }))
                        } catch (e) {
                            console.error('Failed to parse email WebSocket message', e)
                        }
                    }
                })

                // Subscribe to user status changes
                client.subscribe('/topic/user-status', (message) => {
                    if (message.body) {
                        try {
                            const statusUpdate = JSON.parse(message.body)
                            window.dispatchEvent(new CustomEvent('crm-user-status', { detail: statusUpdate }))
                        } catch (e) {
                            console.error('Failed to parse user status change', e)
                        }
                    }
                })

                // Subscribe to single-device session replacement kicks for this user
                client.subscribe('/user/queue/session-kicked', (message) => {
                    if (!message.body) return
                    try {
                        const kick = JSON.parse(message.body)
                        const activeToken = localStorage.getItem('token') || token
                        if (isImpersonatedToken(activeToken)) return
                        const currentSid = getTokenSessionId(activeToken)
                        if (!kick.sessionId || (currentSid && kick.sessionId !== currentSid)) {
                            window.dispatchEvent(new CustomEvent('crm-session-replaced', { detail: kick }))
                        }
                    } catch (e) {
                        console.error('Failed to parse session-kicked WebSocket message', e)
                    }
                })

                // Subscribe to real-time Tally connection status and deal sync (strict tenant destination)
                const loggedCompanyId = localStorage.getItem('companyId')
                if (loggedCompanyId) {
                    client.subscribe(`/topic/company/${loggedCompanyId}/tally-status`, (message) => {
                        if (message.body) {
                            try {
                                const tallyUpdate = JSON.parse(message.body)
                                window.dispatchEvent(new CustomEvent('crm-tally-status', { detail: tallyUpdate }))
                            } catch (e) {
                                console.error('Failed to parse Tally status update', e)
                            }
                        }
                    })

                    client.subscribe(`/topic/company/${loggedCompanyId}/deal-sync`, (message) => {
                        if (message.body) {
                            try {
                                const dealSyncUpdate = JSON.parse(message.body)
                                window.dispatchEvent(new CustomEvent('crm-tally-deal-sync', { detail: dealSyncUpdate }))
                            } catch (e) {
                                console.error('Failed to parse Tally deal sync update', e)
                            }
                        }
                    })

                    client.subscribe(`/topic/company/${loggedCompanyId}/migration`, (message) => {
                        if (message.body) {
                            try {
                                const migProgress = JSON.parse(message.body)
                                window.dispatchEvent(new CustomEvent('crm-migration-progress', { detail: migProgress }))
                            } catch (e) {
                                console.error('Failed to parse migration progress message', e)
                            }
                        }
                    })
                }

            },
            onStompError: (frame) => {
                const brokerMsg = frame?.headers?.['message'] || ''
                console.error('Broker reported error: ' + brokerMsg)
                console.error('Additional details: ' + frame.body)
                if (brokerMsg.includes('SESSION_REPLACED')) {
                    const activeToken = localStorage.getItem('token') || token
                    if (!isImpersonatedToken(activeToken)) {
                        window.dispatchEvent(new CustomEvent('crm-session-replaced', {
                            detail: {
                                message: 'You were signed out because your account was logged in from another device.',
                            },
                        }))
                    }
                }
            },
            onWebSocketClose: () => {
                console.log('WebSocket connection closed')
            }
        })

        client.activate()
        clientRef.current = client

        return () => {
            if (clientRef.current) {
                clientRef.current.deactivate()
                clientRef.current = null
            }
        }
    }, [token])
}
