import json
import logging
import queue
import threading
import time
import urllib.error
import urllib.request

from toychain.src.utils.helpers import block_to_list

from .config import (
    BLOCK_EVENT_ENDPOINT,
    CLIENT_RETRY_DELAY_SECONDS,
    CLIENT_TIMEOUT_SECONDS,
    NODE_REGISTRATION_ENDPOINT,
    build_server_url,
)


logger = logging.getLogger("explorer")


class ExplorerClient:
    def __init__(
        self,
        server_url=None,
        timeout_seconds=CLIENT_TIMEOUT_SECONDS,
        retry_delay_seconds=CLIENT_RETRY_DELAY_SECONDS,
    ):
        self.server_url = (server_url or build_server_url()).rstrip("/")
        self.timeout_seconds = float(timeout_seconds)
        self.retry_delay_seconds = float(retry_delay_seconds)
        self._queue = queue.Queue()
        self._closed = threading.Event()
        self._worker = threading.Thread(target=self._run, name="explorer-client", daemon=True)
        self._worker.start()

    def register_node(self, node_id, enode=None):
        self._enqueue(
            NODE_REGISTRATION_ENDPOINT,
            {
                "node_id": str(node_id),
                "enode": enode,
            },
        )

    def publish_block(self, observer_id, observer_enode, block, received_at, source="accepted"):
        block_repr = block_to_list(block) if getattr(block, "state", None) else None
        payload = {
            "observer_id": str(observer_id),
            "observer_enode": observer_enode,
            "received_at": float(received_at),
            "source": str(source),
            "block": {
                "hash": str(block.hash),
                "parent_hash": block.parent_hash,
                "height": int(block.height),
                "miner_id": str(block.miner_id),
                "timestamp": float(block.timestamp),
                "difficulty": int(block.difficulty),
                "total_difficulty": int(block.total_difficulty),
                "tx_count": len(block.data),
                "nonce": int(block.nonce),
                "transactions_root": str(block.transactions_root),
                "state_hash": block.state.state_hash if getattr(block, "state", None) else None,
                "block_repr": block_repr,
            },
        }
        self._enqueue(BLOCK_EVENT_ENDPOINT, payload)

    def close(self, timeout=1.0):
        self._closed.set()
        self._worker.join(timeout=timeout)

    def _enqueue(self, endpoint, payload):
        if self._closed.is_set():
            return
        self._queue.put((endpoint, payload))

    def _run(self):
        while not self._closed.is_set() or not self._queue.empty():
            try:
                endpoint, payload = self._queue.get(timeout=0.2)
            except queue.Empty:
                continue

            try:
                if not self._post_json(endpoint, payload):
                    if not self._closed.is_set():
                        time.sleep(self.retry_delay_seconds)
                        self._queue.put((endpoint, payload))
            finally:
                self._queue.task_done()

    def _post_json(self, endpoint, payload):
        body = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        request = urllib.request.Request(
            f"{self.server_url}{endpoint}",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                response.read()
            return True
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            logger.debug("Explorer publish failed: %s", exc)
            return False
