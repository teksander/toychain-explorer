import threading
import time


class ExplorerStore:
    def __init__(self):
        self._lock = threading.Lock()
        self._known_nodes = {}
        self._blocks = {}
        self._observations = {}
        self._version = 0

    def register_node(self, node_id, enode=None):
        node_key = str(node_id)
        with self._lock:
            existing = self._known_nodes.get(node_key)
            if existing is not None and existing.get("enode") == enode:
                return False

            self._known_nodes[node_key] = {
                "node_id": node_key,
                "enode": enode,
            }
            self._version += 1
            return True

    def add_block_event(self, event):
        observer_id = str(event["observer_id"])
        block = event["block"]
        block_hash = str(block["hash"])
        received_at = float(event["received_at"])
        source = str(event.get("source", "accepted"))

        with self._lock:
            self._known_nodes.setdefault(
                observer_id,
                {
                    "node_id": observer_id,
                    "enode": event.get("observer_enode"),
                },
            )

            stored_block = self._blocks.get(block_hash)
            if stored_block is None:
                stored_block = {
                    "hash": block_hash,
                    "parent_hash": block.get("parent_hash"),
                    "height": int(block["height"]),
                    "miner_id": str(block["miner_id"]),
                    "timestamp": float(block["timestamp"]),
                    "difficulty": int(block["difficulty"]),
                    "total_difficulty": int(block["total_difficulty"]),
                    "tx_count": int(block.get("tx_count", 0)),
                    "nonce": int(block.get("nonce", 0)),
                    "transactions_root": block.get("transactions_root"),
                    "state_hash": block.get("state_hash"),
                    "block_repr": block.get("block_repr"),
                }
                self._blocks[block_hash] = stored_block
            else:
                if not stored_block.get("transactions_root") and block.get("transactions_root"):
                    stored_block["transactions_root"] = block.get("transactions_root")
                if not stored_block.get("state_hash") and block.get("state_hash"):
                    stored_block["state_hash"] = block.get("state_hash")
                if not stored_block.get("block_repr") and block.get("block_repr") is not None:
                    stored_block["block_repr"] = block.get("block_repr")
                if not stored_block.get("nonce") and block.get("nonce") is not None:
                    stored_block["nonce"] = int(block.get("nonce", 0))

            observers = self._observations.setdefault(block_hash, {})
            current = observers.get(observer_id)
            if current is not None and float(current["received_at"]) <= received_at:
                return False

            observers[observer_id] = {
                "observer_id": observer_id,
                "received_at": received_at,
                "source": source,
            }
            self._version += 1
            return True

    def snapshot(self):
        with self._lock:
            blocks = sorted(
                self._blocks.values(),
                key=lambda block: (int(block["height"]), float(block["timestamp"]), str(block["hash"])),
            )

            observations = []
            for block_hash, observers in self._observations.items():
                for observation in observers.values():
                    observations.append(
                        {
                            "block_hash": block_hash,
                            "observer_id": observation["observer_id"],
                            "received_at": float(observation["received_at"]),
                            "source": observation["source"],
                        }
                    )

            observations.sort(
                key=lambda observation: (
                    float(observation["received_at"]),
                    str(observation["block_hash"]),
                    str(observation["observer_id"]),
                )
            )

            return {
                "meta": {
                    "version": self._version,
                    "generated_at": time.time(),
                    "known_nodes": sorted(self._known_nodes.keys()),
                    "event_count": len(observations),
                },
                "blocks": [dict(block) for block in blocks],
                "observations": observations,
            }
