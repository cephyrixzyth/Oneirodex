import {
  EVERYTHING,
  isFiltered,
  nextSort,
  readBpView,
  saveBpView,
  viewParams,
  viewTitle,
} from './bpView'

test('a view becomes one browse question, and each shelf keeps its own order until asked', () => {
  expect(viewParams(EVERYTHING, 'name')).toEqual({ sort_by: 'name', sort_order: 'asc' })
  const view = {
    sort: 'rating' as const,
    only: ['unplayed' as const],
    saved: { id: 1, name: 'Cosy', tree: { field: 'name', value: 'farm' } },
  }
  const params = viewParams(view, 'name')
  expect(params).toMatchObject({ sort_by: 'rating', sort_order: 'desc' })
  expect(JSON.parse(params.filter_tree)).toEqual({
    op: 'and',
    nodes: [
      { field: 'play_status', value: ['unplayed'] },
      { field: 'name', value: 'farm' },
    ],
  })
  expect(viewTitle(view)).toBe('Not played yet, Cosy')
  expect(isFiltered({ ...EVERYTHING, sort: 'name' })).toBe(false)
  expect(nextSort('first_release_date')).toBe('')
})

test('it is remembered for this tab, and nonsense is not', () => {
  saveBpView({ ...EVERYTHING, only: ['coop'] })
  expect(readBpView().only).toEqual(['coop'])
  window.sessionStorage.setItem('od.big-picture.view', '{"sort":"evil","only":["x"]}')
  expect(readBpView()).toEqual(EVERYTHING)
})
