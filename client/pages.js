export const pages = {
  admin: [
    { path: '/admin/catalog', label: 'Storefront catalog', title: 'Image collection', icon: 'store', group: 'Shops' },
    { path: '/admin/new', label: 'Record a storefront', title: 'Add a shop', icon: 'add', group: 'Shops' },
    { path: '/admin/road-map', label: 'Road map', icon: 'map', group: 'Shops' },
    { path: '/admin/surveys', label: 'Road surveys', icon: 'surveys', group: 'Field team' },
    { path: '/admin/collectors', label: 'Collectors', icon: 'team', group: 'Field team' },
    { path: '/admin', label: 'Overview', icon: 'overview', group: 'System' },
    { path: '/admin/database', label: 'Database', icon: 'database', group: 'System' },
    { path: '/admin/logs', label: 'Request log', icon: 'logs', group: 'System' }
  ],
  collector: [
    { path: '/collector', label: 'My storefronts', title: 'Image collection', icon: 'store', group: 'Shops' },
    { path: '/collector/new', label: 'Record a storefront', title: 'Add a shop', icon: 'add', group: 'Shops' },
    { path: '/collector/walks', label: 'Field walks', icon: 'walks', group: 'Assigned to you' }
  ]
};
// Navigation groups in the order they appear above.
export const grouped = links => [...new Set(links.map(link => link.group))].map(name => ({ name, links: links.filter(link => link.group === name) }));
