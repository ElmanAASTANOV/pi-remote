# A stand-in for a Raspberry Pi: Raspberry Pi OS Lite is Debian with systemd, cron and sshd.
ARG BASE=debian:trixie-slim
FROM ${BASE}
ARG SUDO=yes
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      systemd systemd-sysv dbus openssh-server cron sudo iproute2 nftables procps logrotate \
      bluez python3-dbus python3-gi openvpn openssl avahi-daemon avahi-utils iputils-ping curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/bash pi && useradd -m -s /bin/bash anna \
    && if [ "$SUDO" = yes ]; then echo 'pi ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/010_pi; \
       else echo 'pi:raspberry' | chpasswd && usermod -aG sudo pi; fi \
    && chmod 700 /home/anna \
    && printf '# keep the photos safe\n30 2 * * * /home/pi/backup.sh --all\n*/15 9-17 * * 1-5 curl -s http://localhost/ping\n@reboot /home/pi/start.sh\n#0 5 * * * /home/pi/old.sh\n' | crontab -u pi - \
    && printf 'MAILTO=""\n0 0 1 * * /home/anna/report.sh\n' | crontab -u anna - \
    && printf '15 4 * * 0 /usr/local/bin/clean-logs\n' | crontab -u root - \
    && printf 'SHELL=/bin/sh\n*/5 * * * * root /usr/local/bin/check-temp\n' > /etc/cron.d/check-temp \
    && mkdir -p /home/pi/.ssh && chown pi:pi /home/pi/.ssh && chmod 700 /home/pi/.ssh \
    && systemctl enable ssh cron
COPY nmcli timedatectl date systemctl reboot bluetoothd /usr/local/bin/
COPY bluetooth.service /etc/systemd/system/
RUN systemctl enable bluetooth
CMD ["/sbin/init"]
