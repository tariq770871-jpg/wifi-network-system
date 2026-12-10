const mikrotik = require('../src/modules/devices/mikrotik.service');

/**
 * المرحلة 8 (بند 56) — مراقبة صحة الراوترات:
 * تحليل حرارة/WAN من اللقطة + مهمة مجدولة تسجل القراءات وتنبّه عند الانقطاع.
 */
describe('Router health monitoring', () => {
    describe('snapshot parsers (unit)', () => {
        test('parseTemperature extracts cpu temperature or null', () => {
            expect(mikrotik._parseTemperature([{ name: 'cpu-temperature', value: '61.5C' }])).toBe(61.5);
            expect(mikrotik._parseTemperature([{ name: 'voltage', value: '24.1' }])).toBeNull();
            expect(mikrotik._parseTemperature([])).toBeNull();
            expect(mikrotik._parseTemperature(null)).toBeNull();
        });

        test('findWan: ok / interface_down / no_default_route', () => {
            const interfaces = [{ name: 'ether1', disabled: 'false' }, { name: 'ether2', disabled: 'true' }];
            const okRoute = [{ 'dst-address': '0.0.0.0/0', gateway: '192.168.1.1', interface: 'ether1' }];
            expect(mikrotik._findWan(interfaces, okRoute)).toEqual({ status: 'ok', gateway: '192.168.1.1', interface: 'ether1' });

            const downRoute = [{ 'dst-address': '0.0.0.0/0', gateway: '192.168.1.1', interface: 'ether2' }];
            expect(mikrotik._findWan(interfaces, downRoute).status).toBe('interface_down');
            expect(mikrotik._findWan(interfaces, [])).toMatchObject({ status: 'no_default_route' });
        });
    });

});
