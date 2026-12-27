import { expect, test } from 'vitest'
import { filesOf, linesOf, outputOf, shortName } from './command'

test.each([
  ['/home/pi/backup.sh --all', ['run /home/pi/backup.sh']],
  ['python3 -u /home/pi/x.py /data', ['run python3', 'read /home/pi/x.py']],
  ['/usr/bin/python3 "/home/pi/my app.py"', ['run /usr/bin/python3', 'read /home/pi/my app.py']],
  ['python3 -m http.server', ['run python3']],
  ['cd /srv && ./run.sh > /tmp/out 2>&1 | grep x', ['run grep']],
  ['A=1 nice ~/a.sh; $APP/b.sh', ['run ~/a.sh']],
  ['sh -c "echo hi"', ['run sh']],
  ['', []],
])('files of %s', (command, files) => expect(filesOf(command).map((f) => `${f.how} ${f.file}`)).toEqual(files))

test.each([
  ['python3 /home/pi/monitor/service_monitor.py --mail', 'service_monitor.py'],
  ['test -e /run/systemd/system || SERVICE_MODE=1 /usr/lib/e2fsprogs/e2scrub_all_cron', 'e2scrub_all_cron'],
  ['(/home/pi/backup.sh; date) >> "$HOME/cron.log" 2>&1', 'backup.sh'],
  ['curl -s http://localhost/ping', 'curl -s http://localhost/ping'],
])('short name of %s', (command, name) => expect(shortName(command)).toBe(name))

test('files of a script with more than one line', () => {
  const script = '#!/bin/bash\n# python3 /old.py\nset -e\n/home/pi/backup.sh \\\n  --all\npython3 /home/pi/x.py\n'
  expect(filesOf(linesOf(script)).map((f) => f.file)).toEqual(['/home/pi/backup.sh', 'python3', '/home/pi/x.py'])
})

test.each([
  ['/home/pi/a.sh >> "$HOME/cron.log" 2>&1', '/home/pi/a.sh', 'cron.log'],
  ['(cd /srv; ./a.sh) >> "/var/log/a \\%.log" 2>&1', 'cd /srv; ./a.sh', '/var/log/a %.log'],
  ['(a; b) && (c) >> "$HOME/x" 2>&1', '(a; b) && (c)', 'x'],
  ['/home/pi/a.sh > /dev/null 2>&1', '/home/pi/a.sh > /dev/null 2>&1', null],
])('output of %s', (whole, command, file) => expect(outputOf(whole)).toEqual({ command, file }))
