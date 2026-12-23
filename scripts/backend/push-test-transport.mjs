// The push TEST transport (PL-6): it captures what would have been sent and answers from a script. It lives with the tests, so no
// deployed code can import it and no environment variable can select it.

/**
 * `answers` maps a device token to its ticket (default: a ticket per message); `receipts` maps a ticket id to its receipt (a
 * ticket with none is not ready yet).
 */
export function captureTransport(answers = {}, receipts = {}) {
  const sent = [];
  const asked = [];
  return {
    sent,
    asked,
    async send(messages) {
      return messages.map((message) => {
        sent.push(structuredClone(message));
        return answers[message.to] ?? { kind: 'ticket', ticketId: `test-${sent.length}` };
      });
    },
    async receipts(ticketIds) {
      asked.push(...ticketIds);
      return new Map(ticketIds.flatMap((id) => (receipts[id] ? [[id, receipts[id]]] : [])));
    },
  };
}

/** Which of the private values appear anywhere in `payload` (its JSON text, ignoring case). */
export function leaks(payload, values) {
  const text = (typeof payload === 'string' ? payload : JSON.stringify(payload)).toLowerCase();
  return values.filter((value) => text.includes(String(value).toLowerCase()));
}
