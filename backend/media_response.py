"""Close a media response and release its reservation even if sending fails."""
import anyio
from starlette.responses import FileResponse, StreamingResponse


class TimedFileResponse(FileResponse):
    def __init__(self, path, *, close, seconds, **kwargs):
        super().__init__(path, **kwargs)
        self.close = close
        self.seconds = seconds

    async def __call__(self, scope, receive, send):
        # Stream through ASGI so the deadline covers the actual transfer.
        scope = {**scope, 'extensions': {}}
        try:
            with anyio.fail_after(self.seconds):
                async with anyio.create_task_group() as tasks:
                    async def watch_disconnect():
                        while (await receive())['type'] != 'http.disconnect':
                            pass
                        tasks.cancel_scope.cancel()

                    tasks.start_soon(watch_disconnect)
                    try:
                        await super().__call__(scope, receive, send)
                    finally:
                        tasks.cancel_scope.cancel()
        finally:
            self.close()


class TimedStreamResponse(StreamingResponse):
    def __init__(self, body, *, close, seconds, **kwargs):
        super().__init__(body, **kwargs)
        self.close = close
        self.seconds = seconds

    async def __call__(self, scope, receive, send):
        try:
            with anyio.fail_after(self.seconds):
                await super().__call__(scope, receive, send)
        finally:
            await self.close()
