import base64
import json
import math
from functools import lru_cache
from pathlib import Path

from .config import (
    ANIMATION_DURATION_SECONDS,
    BLOCK_HEIGHT,
    BLOCK_WIDTH,
    COLLISION_STEP,
    DEFAULT_FILE_STEM,
    DEFAULT_PAGE_TITLE,
    LIVE_POLL_INTERVAL_MS,
    MAX_AXIS_TICKS,
    STAGE_HEIGHT,
    STAGE_WIDTH,
    PLOT_MARGIN,
)


def build_payload(snapshot):
    raw_blocks = [dict(block) for block in snapshot.get("blocks", [])]
    observations = [dict(observation) for observation in snapshot.get("observations", [])]
    meta = dict(snapshot.get("meta", {}))

    blocks = _add_placeholder_parents(raw_blocks)
    block_lookup = {block["hash"]: block for block in blocks}

    observer_ids = sorted(
        set(meta.get("known_nodes", []))
        | {str(observation["observer_id"]) for observation in observations}
    )
    total_nodes = len(observer_ids)
    adoption_scale_nodes = max(total_nodes, 1)
    layout = _build_layout()

    height_values = sorted({int(block["height"]) for block in blocks})
    x_positions, box_width = _build_height_positions(height_values, layout)
    acceptance_slots = _build_acceptance_slots(adoption_scale_nodes, layout)

    earliest_observation_by_hash = {}
    for observation in observations:
        block_hash = str(observation["block_hash"])
        current = earliest_observation_by_hash.get(block_hash)
        received_at = float(observation["received_at"])
        if current is None or received_at < current:
            earliest_observation_by_hash[block_hash] = received_at

    nodes = []
    for render_index, block in enumerate(sorted(blocks, key=_block_sort_key)):
        is_placeholder = bool(block.get("is_placeholder", False))
        width = box_width
        block_hash = str(block["hash"])
        detail = _extract_block_detail(block)
        title = [
            "Synthetic genesis anchor" if is_placeholder else f"Block #{int(block['height'])}",
            f"Hash: {block_hash}",
            f"Parent: {block.get('parent_hash')}",
            f"Miner: {block.get('miner_id')}",
            f"Produced at: {block.get('timestamp')}",
            f"Transactions: {int(block.get('tx_count', 0))}",
        ]
        nodes.append(
            {
                "hash": block_hash,
                "parent": block.get("parent_hash"),
                "blockNumber": int(block["height"]),
                "timestamp": None if is_placeholder else float(block["timestamp"]),
                "txs": int(block.get("tx_count", 0)),
                "difficulty": int(block.get("difficulty", 0)),
                "totalDifficulty": int(block.get("total_difficulty", 0)),
                "miner": str(block.get("miner_id")),
                "nonce": None if is_placeholder else block.get("nonce"),
                "transactionsRoot": None if is_placeholder else block.get("transactions_root"),
                "stateHash": block.get("state_hash"),
                "firstSeenAt": earliest_observation_by_hash.get(block_hash),
                "transactions": detail["transactions"],
                "stateVariables": detail["state_variables"],
                "isPlaceholder": is_placeholder,
                "shortHash": block_hash[:6],
                "x": round(x_positions[int(block["height"])], 4),
                "y": round(acceptance_slots[-1] if is_placeholder else acceptance_slots[0], 4),
                "width": round(width, 4),
                "height": round(BLOCK_HEIGHT, 4),
                "renderIndex": render_index,
                "title": "\\n".join(title),
            }
        )

    produce_events = []
    for block in raw_blocks:
        block_hash = str(block["hash"])
        produce_time = min(
            float(block["timestamp"]),
            earliest_observation_by_hash.get(block_hash, float(block["timestamp"])),
        )
        produce_events.append(
            {
                "time": round(produce_time, 6),
                "type": "produce",
                "hash": block_hash,
                "blockNumber": int(block["height"]),
            }
        )

    adopt_events = [
        {
            "time": round(float(observation["received_at"]), 6),
            "type": "adopt",
            "hash": str(observation["block_hash"]),
            "observer": str(observation["observer_id"]),
            "source": str(observation.get("source", "accepted")),
        }
        for observation in observations
        if str(observation["block_hash"]) in block_lookup
    ]

    events = produce_events + adopt_events
    events.sort(
        key=lambda event: (
            float(event["time"]),
            0 if event["type"] == "produce" else 1,
            int(event.get("blockNumber", 10 ** 9)),
            str(event["hash"]),
            str(event.get("observer", "")),
        )
    )

    all_times = [float(event["time"]) for event in events] or [0.0]
    start_time = min(all_times)
    max_time = max(all_times)
    slider_step = _slider_step(start_time, max_time)
    real_blocks = [block for block in raw_blocks if not block.get("is_placeholder")]
    total_transactions = sum(int(block.get("tx_count", 0)) for block in real_blocks)
    axis_ticks = _build_axis_ticks(height_values, x_positions)

    return {
        "meta": {
            "version": int(meta.get("version", 0)),
            "generatedAt": float(meta.get("generated_at", 0.0)),
            "knownNodes": observer_ids,
            "totalNodes": total_nodes,
            "adoptionScaleNodes": adoption_scale_nodes,
            "blockCount": len(real_blocks),
            "eventCount": len(adopt_events),
            "totalTransactions": total_transactions,
            "startTime": round(start_time, 6),
            "maxTime": round(max_time, 6),
            "sliderStep": slider_step,
            "animationDurationSeconds": float(ANIMATION_DURATION_SECONDS),
            "pollIntervalMs": LIVE_POLL_INTERVAL_MS,
            "stageWidth": layout["stageWidth"],
            "stageHeight": layout["stageHeight"],
            "stageAspectRatio": layout["stageWidth"] / layout["stageHeight"],
            "plotLeft": layout["plotLeft"],
            "plotRight": layout["plotRight"],
            "plotTop": layout["plotTop"],
            "plotBottom": layout["plotBottom"],
            "topAdoptionY": acceptance_slots[1] if len(acceptance_slots) > 1 else acceptance_slots[0],
            "mainchainY": acceptance_slots[-1],
            "corridorHalfHeight": layout["corridorHalfHeight"],
            "acceptanceSlotY": acceptance_slots,
            "collisionStep": COLLISION_STEP,
        },
        "axisTicks": axis_ticks,
        "nodes": nodes,
        "events": events,
    }


def export_snapshot(snapshot, output_dir, file_stem=DEFAULT_FILE_STEM, title=DEFAULT_PAGE_TITLE):
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    payload = build_payload(snapshot)
    full_page_path = output_path / f"{file_stem}.html"
    embed_path = output_path / f"{file_stem}.embed.html"
    snapshot_path = output_path / "explorer_snapshot.json"

    full_page_path.write_text(build_full_page(payload, title=title), encoding="utf-8")
    embed_path.write_text(build_embed_fragment(payload), encoding="utf-8")
    snapshot_path.write_text(json.dumps(snapshot, indent=2, ensure_ascii=True), encoding="utf-8")

    return {
        "payload": payload,
        "html_path": full_page_path,
        "embed_path": embed_path,
        "snapshot_path": snapshot_path,
    }


def build_full_page(payload, live_endpoint=None, title=DEFAULT_PAGE_TITLE):
    fragment = build_embed_fragment(payload, live_endpoint=live_endpoint)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
</head>
<body style="margin:0;padding:24px;background:#e9efe6;">
{fragment}
</body>
</html>
"""


def build_embed_fragment(payload, live_endpoint=None):
    endpoint_attr = ""
    if live_endpoint:
        endpoint_attr = f' data-live-endpoint="{live_endpoint}"'
    meta = payload["meta"]
    top_lane_pct = (meta["topAdoptionY"] / meta["stageHeight"]) * 100.0
    bottom_lane_pct = (meta["mainchainY"] / meta["stageHeight"]) * 100.0
    blockchain_card = _render_web_asset(
        "blockchain.html",
        {
            "__TOP_LANE__": f"{top_lane_pct:.4f}",
            "__BOTTOM_LANE__": f"{bottom_lane_pct:.4f}",
            "__STAGE_WIDTH__": meta["stageWidth"],
            "__STAGE_HEIGHT__": meta["stageHeight"],
            "__TOYCHAIN_LOGO_SRC__": _toychain_logo_data_uri(),
        },
    )
    layout = _render_web_asset(
        "layout.html",
        {
            "__LIVE_ENDPOINT_ATTR__": endpoint_attr,
            "__BLOCKCHAIN_CARD__": blockchain_card,
            "__BLOCK_CARD__": _load_web_asset("block.html"),
            "__STATE_CARD__": _load_web_asset("state.html"),
            "__PAYLOAD_JSON__": _json_for_script(payload),
            "__SCRIPT_BUNDLE__": _load_script_bundle(),
        },
    )
    return "\n".join([_inline_styles(), layout])


def _add_placeholder_parents(blocks):
    seen_hashes = {str(block["hash"]) for block in blocks}
    placeholders = []

    for block in blocks:
        parent_hash = block.get("parent_hash")
        if not parent_hash or parent_hash in seen_hashes or int(block["height"]) <= 0:
            continue

        placeholders.append(
            {
                "hash": str(parent_hash),
                "parent_hash": None,
                "height": max(int(block["height"]) - 1, 0),
                "miner_id": "genesis",
                "timestamp": max(float(block["timestamp"]) - 0.000001, 0.0),
                "difficulty": 0,
                "total_difficulty": max(
                    int(block.get("total_difficulty", 0)) - int(block.get("difficulty", 0)),
                    0,
                ),
                "tx_count": 0,
                "state_hash": None,
                "is_placeholder": True,
            }
        )
        seen_hashes.add(parent_hash)

    return blocks + placeholders


def _extract_block_detail(block):
    block_repr = block.get("block_repr")
    if not isinstance(block_repr, list):
        return {
            "transactions": [],
            "state_variables": None,
        }

    transactions = block_repr[2] if len(block_repr) > 2 and isinstance(block_repr[2], list) else []
    state_variables = block_repr[8] if len(block_repr) > 8 else None
    return {
        "transactions": transactions,
        "state_variables": state_variables,
    }


def _block_sort_key(block):
    return (int(block["height"]), float(block["timestamp"]), str(block["hash"]))


def _build_layout():
    corridor_half_height = (BLOCK_HEIGHT / 2.0) + PLOT_MARGIN
    edge_padding = corridor_half_height + PLOT_MARGIN
    return {
        "stageWidth": STAGE_WIDTH,
        "stageHeight": STAGE_HEIGHT,
        "plotLeft": PLOT_MARGIN,
        "plotRight": STAGE_WIDTH - PLOT_MARGIN,
        "plotTop": edge_padding,
        "plotBottom": STAGE_HEIGHT - edge_padding,
        "corridorHalfHeight": corridor_half_height,
    }


def _build_height_positions(height_values, layout):
    if not height_values:
        return {}, BLOCK_WIDTH

    usable_span = max(layout["plotRight"] - layout["plotLeft"], BLOCK_WIDTH)
    if len(height_values) == 1:
        box_width = min(BLOCK_WIDTH, usable_span)
        return {height_values[0]: layout["plotLeft"] + (box_width / 2.0)}, box_width

    box_width = min(BLOCK_WIDTH, usable_span)
    center_left = layout["plotLeft"] + (box_width / 2.0)
    center_right = layout["plotRight"] - (box_width / 2.0)

    if center_right <= center_left:
        midpoint = layout["plotLeft"] + (usable_span / 2.0)
        return {height: midpoint for height in height_values}, box_width

    center_step = (center_right - center_left) / float(len(height_values) - 1)
    x_positions = {
        height: center_left + (index * center_step)
        for index, height in enumerate(height_values)
    }
    return x_positions, box_width


def _build_acceptance_slots(total_nodes, layout):
    if total_nodes <= 0:
        return [round(layout["plotBottom"], 4)]

    if total_nodes == 1:
        return [round(layout["plotBottom"], 4), round(layout["plotBottom"], 4)]

    span = layout["plotBottom"] - layout["plotTop"]
    slots = [round(layout["plotTop"], 4)]
    slots.extend(
        round(layout["plotTop"] + (span * (level - 1) / (total_nodes - 1)), 4)
        for level in range(1, total_nodes + 1)
    )
    return slots


def _build_axis_ticks(height_values, x_positions):
    if not height_values:
        return []

    axis_step = max(1, math.ceil(len(height_values) / MAX_AXIS_TICKS))
    ticks = []
    for index, height in enumerate(height_values):
        if index % axis_step == 0 or index == len(height_values) - 1:
            ticks.append(
                {
                    "height": int(height),
                    "x": round(x_positions[height], 4),
                }
            )
    return ticks


def _slider_step(start_time, max_time):
    span = max(max_time - start_time, 0.0)
    if span <= 0:
        return 1.0
    return round(max(span / 400.0, 0.1), 4)


def _json_for_script(payload):
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=True).replace("</", "<\\/")


WEB_DIR = Path(__file__).resolve().parent / "web"
ASSETS_DIR = Path(__file__).resolve().parents[2] / "assets"


@lru_cache(maxsize=None)
def _load_web_asset(relative_path):
    return (WEB_DIR / relative_path).read_text(encoding="utf-8")


def _render_web_asset(relative_path, replacements):
    content = _load_web_asset(relative_path)
    for placeholder, value in replacements.items():
        content = content.replace(placeholder, str(value))
    return content


def _inline_styles():
    return f"<style>\n{_load_web_asset('styles.css')}\n</style>"


@lru_cache(maxsize=1)
def _toychain_logo_data_uri():
    encoded = base64.b64encode((ASSETS_DIR / "toychain_logo.png").read_bytes()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


@lru_cache(maxsize=1)
def _load_script_bundle():
    script_files = ["blockchain.js", "block.js", "state.js", "app.js"]
    return "\n\n".join(_load_web_asset(script_file) for script_file in script_files)
