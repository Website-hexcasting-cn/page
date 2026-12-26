interface FastLink {
    name: string;
    link: string;
    icon: string;
}
const quickLinks: FastLink[] = [
    // {
    //     name: '首页',
    //     link: '/',
    //     icon: 'home'
    // }
]
// icon可以是astro图标组件名称，也可以是url图片地址
export default quickLinks;