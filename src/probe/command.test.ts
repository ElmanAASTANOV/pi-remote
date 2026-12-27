import { expect, test } from 'vitest'
import { filesOf } from './command'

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
