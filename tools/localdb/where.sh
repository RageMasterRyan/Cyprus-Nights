# Where the private copy lives (used by make.sh, fresh.sh and fill.py). It only listens on a file in its own folder, not on the network.
export CNDB=${CNDB:-/var/lib/postgresql/cn-localdb} CNPORT=${CNPORT:-54329}
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
START="$BIN/pg_ctl -D $CNDB/data -l $CNDB/log -w start -o \"-p $CNPORT -c listen_addresses='' -c unix_socket_directories=$CNDB -c fsync=off -c shared_buffers=512MB\""
P="psql -h $CNDB -p $CNPORT -U postgres -q"
