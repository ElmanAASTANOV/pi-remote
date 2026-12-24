#!/bin/sh
# Gives a stand-in something to watch, run inside it as root: a service with two subprocesses, a port and a log,
# and a program of anna's that writes to a log file and ignores a polite request to quit.
cat > /usr/local/bin/weather <<'P'
#!/usr/bin/perl
use strict; use IO::Socket; $| = 1;
my $server = IO::Socket::INET->new(LocalAddr => '0.0.0.0', LocalPort => 8080, Listen => 5, ReuseAddr => 1) or die;
sub worker { my ($name, $work) = @_; return if fork; $0 = "weather: $name"; $SIG{TERM} = 'DEFAULT'; $work->() while 1 }
worker('sensor', sub { my $x = 0; $x += sqrt $_ for 1 .. 150_000 + 100_000 * (1 + sin(time / 9)); print "sensor read ", 18 + int(rand 5), " degrees\n" if rand() < .3; select undef, undef, undef, .4 });
worker('forecast', sub { my @keep = ('x' x 9_000_000); sleep 7; print "forecast updated\n" });
print "weather listens on port 8080\n";
while (1) { my $c = $server->accept or next; print $c "HTTP/1.0 200 OK\r\n\r\nsunny\n"; close $c }
P
cat > /usr/local/bin/photo-sync <<'P'
#!/bin/sh
trap '' TERM
while :; do echo "$(date +%T) looked for new photos" >> /home/anna/photo-sync.log; sleep 5; done
P
chmod 755 /usr/local/bin/weather /usr/local/bin/photo-sync
printf '[Unit]\nDescription=Weather station\n[Service]\nUser=pi\nWorkingDirectory=/home/pi\nExecStart=/usr/local/bin/weather\nRestart=on-failure\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/weather.service
printf '[Service]\nUser=anna\nWorkingDirectory=/home/anna\nExecStart=/bin/sh -c "exec /usr/local/bin/photo-sync >> /home/anna/photo-sync.log"\nTimeoutStopSec=2\n' > /etc/systemd/system/photo-sync.service
systemctl daemon-reload
systemctl restart weather photo-sync
