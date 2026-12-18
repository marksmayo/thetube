import unittest

from track_junctions import branch_endpoint, extract


def node(node_id, x, z):
    return {'type': 'node', 'id': node_id, 'lon': x / 69428 - .125, 'lat': 51.51 - z / 111260}


class TrackJunctionTests(unittest.TestCase):
    def test_branch_endpoints_stop_at_exactly_fifteen_metres_on_long_track_edges(self):
        nodes = {1: node(1, 0, 0), 2: node(2, 100, 0)}
        way = {'nodes': [1, 2]}
        endpoint = branch_endpoint(way, 1, 1, nodes)
        self.assertAlmostEqual(endpoint[0], 15, delta=.01)
        self.assertAlmostEqual(endpoint[1], 0, delta=.01)

    def test_extracts_a_real_three_way_switch_on_the_matching_tube_line(self):
        network = {'lines': [{
            'id': 'northern', 'name': 'Northern',
            'segments': [['a', 'b', [[0, 0], [100, 0]]]],
        }]}
        switch = node(77, 50, 0) | {'tags': {'railway': 'switch', 'railway:switch': 'single'}}
        geometry = {'elements': [
            node(1, 35, 0), node(77, 50, 0), node(2, 65, 0), node(3, 50, 15),
            {'type': 'way', 'id': 10, 'nodes': [1, 77, 2], 'tags': {'line': 'Northern', 'operator:wikidata': 'Q20075'}},
            {'type': 'way', 'id': 11, 'nodes': [77, 3], 'tags': {'line': 'Northern', 'operator:wikidata': 'Q20075'}},
        ]}
        result = extract(network, [switch], geometry)
        self.assertEqual(len(result['records']), 1)
        record = result['records'][0]
        self.assertEqual((record['lineId'], record['from'], record['to']), ('northern', 'a', 'b'))
        self.assertAlmostEqual(record['progress'], .5, places=2)
        self.assertEqual(len(record['branches']), 3)
        self.assertTrue(all(14 <= ((x - 50) ** 2 + z ** 2) ** .5 <= 16 for x, z in record['branches']))

    def test_excludes_nearby_switches_without_three_connected_line_branches(self):
        network = {'lines': [{'id': 'jubilee', 'name': 'Jubilee', 'segments': [['a', 'b', [[0, 0], [100, 0]]]]}]}
        switch = node(77, 50, 0) | {'tags': {'railway': 'switch'}}
        geometry = {'elements': [node(1, 30, 0), node(77, 50, 0), node(2, 70, 0),
            {'type': 'way', 'id': 10, 'nodes': [1, 77, 2], 'tags': {'line': 'Jubilee', 'operator:wikidata': 'Q20075'}}]}
        self.assertEqual(extract(network, [switch], geometry)['records'], [])


if __name__ == '__main__':
    unittest.main()
