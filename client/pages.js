export const pages = {
  admin: [
    { path: '/admin/catalog', label: 'Storefront catalog', title: 'Image collection', icon: 'store' },
    { path: '/admin/surveys', label: 'Road surveys', icon: 'surveys' },
    { path: '/admin/road-map', label: 'Road map', icon: 'map' },
    { path: '/admin/collectors', label: 'Collectors', icon: 'team' },
    { path: '/admin', label: 'Overview', icon: 'overview' },
    { path: '/admin/database', label: 'Database', icon: 'database' },
    { path: '/admin/logs', label: 'Request log', icon: 'logs' }
  ],
  collector: [
    { path: '/collector', label: 'My storefronts', title: 'Image collection', icon: 'store' },
    { path: '/collector/walks', label: 'Field walks', icon: 'walks' },
    { path: '/collector/new', label: 'Record a storefront', title: 'New capture', icon: 'add' }
  ]
};
