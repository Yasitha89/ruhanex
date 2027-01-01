import assert from 'node:assert/strict';
import { init } from 'echarts';
import { designChanges, designMarkerSeries, shiftClock } from '../src/utils/shiftDesignMarkers.js';

const run = (designCode, startTime) => ({ designCode, startTime });
const changes = designChanges([
  run('A', '2027-01-01T19:00:00Z'),
  run('A', '2027-01-01T18:00:00Z'),
  run('A', '2027-01-01T18:05:00Z'),
  run('B', '2027-01-01T18:31:15Z'),
  run('C', 'invalid'),
]);
assert.deepEqual(designChanges(null), []);
assert.deepEqual(changes.map(c => [c.previous, c.code, shiftClock(c.at)]),
  [['A', 'B', '00:01'], ['B', 'A', '00:30']]);
const markers = designMarkerSeries(changes);
assert.match(markers.markLine.data[0].tooltip.formatter(), /00:01:15.*A → B/);
const chart = init(null, null, { renderer: 'svg', ssr: true, width: 700, height: 300 });
try {
  const at = changes[0].at;
  chart.setOption({
    xAxis: { type: 'time' }, yAxis: { type: 'value' },
    series: [{ type: 'line', data: [[at - 60000, 1], [at + 60000, 3]] }, markers],
  });
  const svg = chart.renderToSVGString();
  assert.match(svg, /#f97316/i);
  assert.match(svg, />B<\/text>/);
} finally {
  chart.dispose();
}
