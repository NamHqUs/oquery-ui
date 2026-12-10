import { AssistantRuntimeProvider, ComposerPrimitive, MessagePrimitive, ThreadPrimitive, useLocalRuntime } from "@assistant-ui/react";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { MetadataEntity } from "../../domains/domain-model";
import Icon from "../../shared/icon/icon";
import { type AssistantMode, createLangGraphChatAdapter } from "./langgraph-chat-adapter";

type CopilotThreadProps = {
  mode: AssistantMode;
  entities: MetadataEntity[];
  getEditorText: () => string;
  onStatement: (statement: string) => void;
};

function UserMessage() {
  return <MessagePrimitive.Root className="playground-chat-message playground-chat-message-user"><MessagePrimitive.Parts /></MessagePrimitive.Root>;
}

function AssistantMessage() {
  return <MessagePrimitive.Root className="playground-chat-message playground-chat-message-assistant"><MessagePrimitive.Parts /></MessagePrimitive.Root>;
}

export default function CopilotThread({ mode, entities, getEditorText, onStatement }: CopilotThreadProps) {
  // The runtime keeps one adapter for the life of the thread; it reads the latest props when a message is sent.
  const latest = useRef({ mode, entities, getEditorText, onStatement });
  useLayoutEffect(() => {
    latest.current = { mode, entities, getEditorText, onStatement };
  });
  const adapter = useMemo(
    () => createLangGraphChatAdapter(() => {
      const current = latest.current;
      return { mode: current.mode, entities: current.entities, editorText: current.getEditorText(), applyStatement: current.onStatement };
    }),
    [],
  );
  const runtime = useLocalRuntime(adapter);
  return <AssistantRuntimeProvider runtime={runtime}>
    <ThreadPrimitive.Root className="playground-chat">
      <ThreadPrimitive.Viewport className="playground-chat-viewport">
        <ThreadPrimitive.Messages>
          {({ message }) => (message.role === "user" ? <UserMessage /> : <AssistantMessage />)}
        </ThreadPrimitive.Messages>
      </ThreadPrimitive.Viewport>
      <ComposerPrimitive.Root className="playground-chat-composer">
        <ComposerPrimitive.Input placeholder="Ask a question about your data..." rows={1} />
        <ComposerPrimitive.Send className="playground-chat-send" aria-label="Send" title="Send"><Icon name="send" size={11} /></ComposerPrimitive.Send>
      </ComposerPrimitive.Root>
    </ThreadPrimitive.Root>
  </AssistantRuntimeProvider>;
}
