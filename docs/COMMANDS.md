# Winslow — Vehicle Commands (opt-in)

> **At your own risk.** Commands let your copy of Winslow control your car: unlock it, start climate, change charging. They're off by default. Turning them on is your choice and your responsibility; see [Legal](../README.md#legal-use-at-your-own-risk).

Winslow is **read-only by default**. It never sends a command to your car.
This page explains how to turn commands on if you want them, what they
need, what can go wrong, and how to add your own.

> **Do not enable commands on a deployment you do not fully control.**
> A command can unlock the car, open the trunk, and start it. Anyone who
> can reach your dashboard with a valid session can send one. Keep the
> dashboard behind Cloudflare Access or a strong dashboard password,
> and never publish the dashboard URL.

> **Read this first — signing.** Tesla requires every command payload to
> be signed with your app's private key before the car will act on it.
> The direct Fleet API call this template makes (`POST
> /api/1/vehicles/{vin}/command/{name}`) sends the command **unsigned**.
> That works only for vehicles that do not require the Vehicle Command
> Protocol — mostly pre-2021 Model S/X and B2B/fleet vehicles. For a
> modern consumer car (Model 3/Y, 2021+ S/X — including a 2025 Model Y),
> the car **rejects unsigned commands** and nothing happens. For those
> cars the supported path is the
> [Vehicle Command Proxy](https://github.com/teslamotors/vehicle-command)
> (`tesla-http-proxy`): a small service that holds your private key and
> signs each command before forwarding it to Fleet API. The Worker
> endpoint, dashboard card, and MCP tool in this template are the
> control surface; the proxy is the signing layer. If you do not run
> the proxy, commands will fail on a modern car with a signing error —
> that is the car refusing, not a bug in this template. See
> "What can go wrong" below.

## What commands are included

The Worker ships a fixed allowlist — these are the only commands it will
ever send. The command name is looked up in that list; a caller cannot
smuggle an arbitrary Fleet API path into a request.

| Command | What it does | Scope needed |
|---|---|---|
| `door_lock` | Locks the car | `vehicle_cmds` |
| `door_unlock` | Unlocks the car | `vehicle_cmds` |
| `flash_lights` | Flashes the headlights (car must be in park) | `vehicle_cmds` |
| `honk_horn` | Honks the horn (car must be in park) | `vehicle_cmds` |
| `auto_conditioning_start` | Starts climate preconditioning | `vehicle_cmds` |
| `auto_conditioning_stop` | Stops climate preconditioning | `vehicle_cmds` |
| `charge_port_door_open` | Opens the charge port door | `vehicle_cmds` |
| `charge_port_door_close` | Closes the charge port door | `vehicle_cmds` |
| `charge_start` | Starts charging | `vehicle_charging_cmds` |
| `charge_stop` | Stops charging | `vehicle_charging_cmds` |
| `charge_max_range` | Charges in max-range mode | `vehicle_charging_cmds` |
| `charge_standard` | Charges in standard mode | `vehicle_charging_cmds` |
| `set_charge_limit` | Sets the charge limit (50–100%) | `vehicle_charging_cmds` |
| `actuate_trunk` | Opens the front or rear trunk (`which_trunk: front` or `rear`) | `vehicle_cmds` |

Charging commands need `vehicle_charging_cmds` in addition to
`vehicle_cmds`. Everything else needs `vehicle_cmds`.

## How to turn commands on

Three things, in order. Skip any of them and commands stay off.

### 1. Add the scopes to your Tesla developer app

On [developer.tesla.com](https://developer.tesla.com), open your app and
add `vehicle_cmds` to its scopes. Add `vehicle_charging_cmds` too if you
want the charging commands. Save the app.

### 2. Set `COMMANDS_ENABLED=1` on the Worker

This is the kill-switch. The Worker refuses every command unless it is
set to exactly `1`. With it unset (the default) the endpoint returns
403 and the dashboard hides the buttons.

With wrangler:

```sh
npx wrangler secret put COMMANDS_ENABLED
# enter: 1
```

Or set it as a plain-text variable in the Cloudflare dashboard under
Workers → your worker → Settings → Variables. It is a variable, not a
secret — `1` is not sensitive — but the secret flow works fine too.

### 3. Re-authorize with Tesla

Scopes are granted at OAuth time, so the existing token does not gain
the new scopes on its own. In the dashboard, go through the Connect
step again (Setup → Connect Tesla account). When `COMMANDS_ENABLED=1`
the authorize URL requests `vehicle_cmds` and `vehicle_charging_cmds`
alongside the read scopes; without it the URL stays read-only.

Also confirm the virtual key is paired: the public key must be served
at `https://<your-domain>/.well-known/appspecific/com.tesla.3p.public-key.pem`
and the partner account registered (SETUP.md steps 6–7 cover both).
Commands are rejected by the car if no paired key is present.

## How to use commands

- **Dashboard:** a Commands card appears after the Alerts section, only while `COMMANDS_ENABLED=1` (it is hidden otherwise).
  Each button sends one command and shows the result underneath.
  The card is hidden (buttons disabled) while commands are off.
- **API:** `POST /api/command` with a dashboard session cookie or
  Bearer token, body `{ "command": "door_lock" }`. For
  `set_charge_limit` add `"args": { "percent": 80 }`; for
  `actuate_trunk` add `"args": { "which_trunk": "front" }`.
  Responses: `200 { ok: true, command, result }`, `400` unknown
  command or bad args, `403` commands disabled, `401` unauthenticated,
  `405` anything but POST, `502` the Fleet API rejected it.
- **MCP:** the `send_command` tool takes the same `command` (+
  `percent` / `which_trunk`) arguments. It is disabled unless
  `COMMANDS_ENABLED=1`, exactly like the HTTP endpoint.

## How to add a command of your own (customize further)

1. Pick the Fleet API command name from Tesla's
   [Vehicle Commands](https://developer.tesla.com/docs/fleet-api/endpoints/vehicle-commands)
   docs, e.g. `remote_start_drive`.
2. Add one line to the `COMMANDS` map in `worker.js`:
   `remote_start_drive: { endpoint: "remote_start_drive", body: () => ({}) },`
   If the command takes arguments, add a `body: (a) => ({ ... })`
   function and validate the args in the `/api/command` handler, the
   same way `set_charge_limit` validates `percent` (50–100) and
   `actuate_trunk` validates `which_trunk` (`front`/`rear`). Never
   pass user input straight into the Fleet URL or body.
3. Add a button for it in the dashboard Commands card and, if you use
   MCP, a matching entry in the `send_command` tool description.
4. Run `python3 tests/qc_check.py` (0 failures required) and the security
   tests in `tests/test_security.sh` before deploying. A new command that
   is not on the allowlist must return 400.

## What can go wrong

- **The command is rejected / nothing happens on a modern car:** this
  is the signing requirement, not a bug. Tesla's docs are explicit:
  "If a command is not signed, the vehicle will reject the request and
  perform no action." The direct Fleet API call in this template is
  unsigned. It works on vehicles that do not require the Vehicle
  Command Protocol (pre-2021 S/X, most B2B/fleet vehicles). On a modern
  consumer car you must run the
  [Vehicle Command Proxy](https://github.com/teslamotors/vehicle-command)
  (`tesla-http-proxy`) with your private key and send commands through
  the proxy yourself. The Worker has no proxy setting today: its
  dashboard buttons call Fleet API directly, unsigned. The proxy signs
  each command with your virtual key before forwarding it to Fleet API.
  Running the proxy needs a small server of its own — it is outside
  this template. Do not expect the dashboard buttons to move a 2021+
  consumer car.
- **403 from /api/command:** `COMMANDS_ENABLED` is not `1` on the
  Worker. Set it (step 2 above) and redeploy.
- **401 / `insufficient scope` from Tesla:** the token was issued
  before the scopes were added. Re-authorize (step 3).
- **The car ignores the command / `vehicle rejected`:** the virtual
  key is not paired with this car. Pair it via the Tesla app deep
  link (`https://tesla.com/_ak/<your-domain>`) and confirm the public
  key URL serves the right key.
- **Newer cars (2021+ mostly):** Tesla requires the Vehicle Command
  Protocol — commands must be signed with the private key. See the
  note at the top of this file: the direct Fleet API call in this
  template is unsigned and the car will reject it. The supported path
  is the [Vehicle Command Proxy](https://github.com/teslamotors/vehicle-command)
  (`tesla-http-proxy`), which holds your private key and signs each
  command before forwarding it to Fleet API. Running the proxy is
  outside this template (it needs a small server of its own); the
  Worker endpoint stays as-is and the proxy sits between it and
  Tesla. This is the required route for a modern consumer car — not
  just an advanced option.

## Turning commands off again

Delete the `COMMANDS_ENABLED` variable (or set it to `0`) and
redeploy. The endpoint immediately returns 403, the dashboard hides
the buttons, and the MCP tool refuses. The token keeps its scopes
until it expires — to revoke the scopes entirely, remove them from
the Tesla app and re-authorize.
