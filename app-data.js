const emptyCity = () => ({ water: [], park: [], major: [], street: [], rail: [] })

async function readJson(fetcher, name) {
  const response = await fetcher('/' + name + '.json')
  if (!response?.ok) throw new Error(name + ' data is unavailable' + (response?.status ? ' (' + response.status + ')' : ''))
  return response.json()
}

export async function loadAppData(fetcher = fetch) {
  const [network, timetable, cityResult] = await Promise.all([
    readJson(fetcher, 'network'),
    readJson(fetcher, 'timetable'),
    readJson(fetcher, 'city').then((city) => ({ city, unavailable: false })).catch(() => ({ city: emptyCity(), unavailable: true })),
  ])
  if (!Array.isArray(network.lines) || !network.stations || !Array.isArray(timetable.patterns) || !timetable.services)
    throw new Error('Network or timetable data has an invalid format')
  return { network, timetable, city: cityResult.city, cityUnavailable: cityResult.unavailable }
}
