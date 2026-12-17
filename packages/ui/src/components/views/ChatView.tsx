import React from 'react';
import { ChatContainer } from '@/components/chat/ChatContainer';
import { ChatErrorBoundary } from '@/components/chat/ChatErrorBoundary';
import { useSessionUIStore } from '@/sync/session-ui-store';

type ChatViewProps = {
    active?: boolean;
    readOnly?: boolean;
    isolateMainSession?: boolean;
    pinnedSession?: { sessionId: string; directory: string | null };
    onOpenPinnedSession?: (sessionId: string, directory: string | null) => void;
    registerParentSessionBack?: (handler: (() => void) | null) => void;
};

export const ChatView: React.FC<ChatViewProps> = ({
    active = true,
    readOnly = false,
    isolateMainSession = false,
    pinnedSession,
    onOpenPinnedSession,
    registerParentSessionBack,
}) => {
    const currentSessionId = useSessionUIStore((state) => (pinnedSession ? null : state.currentSessionId));

    return (
        <ChatErrorBoundary sessionId={pinnedSession?.sessionId ?? currentSessionId ?? undefined}>
            <ChatContainer
                active={active}
                readOnly={readOnly}
                isolateMainSession={isolateMainSession}
                pinnedSession={pinnedSession}
                onOpenPinnedSession={onOpenPinnedSession}
                registerParentSessionBack={registerParentSessionBack}
            />
        </ChatErrorBoundary>
    );
};
