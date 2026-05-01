# Toychain Block Explorer

This is an easy-to-use block explorer for Toychain. It was fully generated using GPT-5.5.

## Example

![Toychain Block Explorer example](demo.png)

## Requirements

None, just run the python server and have Toychain nodes publish their blocks to the server.

## Run

1) Start the explorer server:

```bash
python3 src/plugins/toychain-explorer/server.py
```

Or provide a custom host/port `--host 127.0.0.1 --port 8765` (e.g. to host in a different machine)

Open `http://127.0.0.1:8765` in a browser.

2) Publish blocks from nodes by passing `publish=True` and the explorer URL:

```python
node = Node(id, host, port, consensus, publish=True, explorer_url="http://127.0.0.1:8765")
```
