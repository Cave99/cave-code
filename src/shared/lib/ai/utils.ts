
export function createStreamingResponse(stream: ReadableStream<any> | AsyncIterable<any>) {
    const encoder = new TextEncoder();

    const readable = new ReadableStream({
        async start(controller) {
            try {
                const iterator = stream as any;
                for await (const delta of iterator) {
                    // Check if controller is still open (desiredSize is null if errored/closed)
                    if (controller.desiredSize === null) {
                        return;
                    }

                    // Serialize objects to JSON with newline delimiter
                    const data = typeof delta === 'object'
                        ? JSON.stringify(delta) + '\n'
                        : delta;

                    try {
                        controller.enqueue(encoder.encode(data));
                    } catch (e: any) {
                        // Ignore errors if controller is already closed (client disconnected)
                        if (e.message?.includes('Controller is already closed') ||
                            e.code === 'ERR_INVALID_STATE') {
                            return;
                        }
                        throw e;
                    }
                }

                try {
                    controller.close();
                } catch (e) {
                    // Ignore close errors
                }
            } catch (error: any) {
                // Ignore errors if controller is already closed
                if (error.message?.includes('Controller is already closed') ||
                    error.code === 'ERR_INVALID_STATE') {
                    return;
                }
                console.error('Streaming error:', error);
                try {
                    controller.error(error);
                } catch (e) {
                    // Ignore error reporting errors
                }
            }
        },
        cancel() {
            // Optional: handle cancellation cleanup if needed
        }
    });

    return new Response(readable, {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'X-Accel-Buffering': 'no',
        },
    });
}
