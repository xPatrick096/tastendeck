#!/bin/bash
# Stream-Deck-Helfer, aufgerufen vom PC per: ssh homeserver deck <befehl>
# Installation: sudo install -m 755 deck.sh /usr/local/bin/deck  (Pterodactyl-Container-Name ggf. anpassen)
set -euo pipefail
case "${1:-}" in
  states)  docker ps -a --format '{{.Names}} {{.State}}' ;;
  restart) docker restart "$2" >/dev/null ;;
  ptero)   # ptero <server-id> start|stop|restart|toggle [container-uuid]
    [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "server-id fehlt" >&2; exit 2; }
    action="${3:-}"
    if [ "$action" = toggle ]; then
      [ "$(docker inspect -f '{{.State.Running}}' "${4:?uuid fehlt}" 2>/dev/null)" = true ] && action=stop || action=start
    fi
    [[ "$action" =~ ^(start|stop|restart)$ ]] || { echo "aktion ungueltig" >&2; exit 2; }
    # Nie per RCON stoppen: Wings wertet das als Crash und startet neu
    echo "app(Pterodactyl\Repositories\Wings\DaemonPowerRepository::class)->setServer(Pterodactyl\Models\Server::findOrFail($2))->send('$action');" \
      | docker exec -i pterodactyl-panel-panel-1 php artisan tinker >/dev/null ;;
  *) echo "usage: deck states | restart <container> | ptero <id> start|stop|restart|toggle [uuid]" >&2; exit 2 ;;
esac
