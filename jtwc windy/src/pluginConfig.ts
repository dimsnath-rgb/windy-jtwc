import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
    name: 'windy-plugin-jtwc-rsc',
    version: '1.0.3',
    icon: '🌀',
    title: 'Cyclones JTWC - Regard sur le ciel',
    description: 'Trajectoires et alertes JTWC sur l image satellite de Windy.',
    author: 'Regard sur le ciel',
    desktopUI: 'embedded',
    mobileUI: 'small',
    routerPath: '/jtwc-rsc',
    private: true,
};

export default config;
