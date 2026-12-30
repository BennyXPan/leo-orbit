import React, { useLayoutEffect, useRef } from "react";
import { ArrowUp, ChevronDown, X } from "lucide-react";
import "./composer.css";

// A single, stable focus target through keyboard and voice transitions.
export function Composer({
  input,
  value,
  setValue,
  pending,
  privateMode,
  close,
  send,
  suggestions = [],
}) {
  const composing = useRef(false);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
  }, [input]);
  const submit = (e) => {
    e.preventDefault();
    if (value.trim() && !pending && !composing.current) send(value.trim());
  };
  return (
    <div className="leoComposer">
      <form className="keyboard orbitField" onSubmit={submit}>
        <button
          type="button"
          onClick={close}
          className="foldField"
          aria-label="取消文字输入"
          title="收起键盘"
        >
          {pending ? <X size={19} /> : <ChevronDown size={21} />}
        </button>
        <label htmlFor="meetQ" className="orbitLabel">
          向 Leo 提问
        </label>
        <input
          id="meetQ"
          ref={input}
          autoComplete="off"
          enterKeyHint="send"
          aria-label="向 Leo 提问"
          spellCheck={privateMode ? false : undefined}
          autoCorrect={privateMode ? "off" : undefined}
          placeholder={
            privateMode ? "向我的 Mac 提问" : "问 Leo，或说「记住…」"
          }
          value={value}
          maxLength={500}
          disabled={pending}
          onChange={(e) => setValue(e.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              (e.nativeEvent.isComposing ||
                e.nativeEvent.keyCode === 229 ||
                composing.current)
            )
              e.preventDefault();
          }}
        />
        <button
          type="submit"
          aria-label="发送问题"
          disabled={pending || !value.trim()}
        >
          <ArrowUp size={20} strokeWidth={2.25} />
        </button>
      </form>
      {!!suggestions.length && (
        <div
          className="quickKeys"
          aria-label="试着提问"
          hidden={!!value || pending}
        >
          {suggestions.slice(0, 3).map((item) => (
            <button
              type="button"
              key={item}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => send(item)}
            >
              {item}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
