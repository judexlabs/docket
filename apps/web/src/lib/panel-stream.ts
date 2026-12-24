export interface PanelStreamEvent {
  type: 'seat-started' | 'seat-completed' | 'panel-synthesized';
  payload: Record<string, unknown>;
}

function parseFrame(frame: string) {
  let eventName = '';

  let dataRaw = '';

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataRaw += line.slice(5).trim();
    }
  }

  if (!dataRaw) {
    return null;
  }

  try {
    const parsed = JSON.parse(dataRaw) as Record<string, unknown>;

    const type = eventName || (typeof parsed.type === 'string' ? parsed.type : '');

    if (type !== 'seat-started' && type !== 'seat-completed' && type !== 'panel-synthesized') {
      return null;
    }

    return { type, payload: parsed } satisfies PanelStreamEvent;
  } catch {
    return null;
  }
}

export async function consumePanelStreamResponse(
  response: Response,
  onEvent: (event: PanelStreamEvent) => void,
) {
  if (!response.body) {
    const text = await response.text();

    for (const frame of text.split(/\r?\n\r?\n/)) {
      const event = parseFrame(frame);

      if (event) {
        onEvent(event);
      }
    }

    return;
  }

  const reader = response.body.getReader();

  const decoder = new TextDecoder();

  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split(/\r?\n\r?\n/);

    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const event = parseFrame(frame);

      if (event) {
        onEvent(event);
      }
    }
  }

  buffer += decoder.decode();

  if (buffer.trim()) {
    const event = parseFrame(buffer);

    if (event) {
      onEvent(event);
    }
  }
}
