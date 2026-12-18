import React from "react";
import {Link} from "react-router";
import {ComponentContext, PageContext} from "../../../../dms/packages/dms/src/patterns/page/context";
import {resolveSubdomainPath} from "../../../../dms/packages/dms/src/utils/subdomainPath";

// The footer builds its own links instead of going through utils/nav.js, so it needs
// the same link-page rule: a page carrying `nav_link` (page.format.js) points at that
// destination, not at its own slug. Without this the footer keeps linking to a slug
// that only exists to redirect.
const footerHref = (d) => (d?.nav_link
    ? resolveSubdomainPath(`${d.nav_link}`)
    : `/${d?.url_slug}`);

// A child is listed under its parent's column unless it's hidden from nav or its footer
// flag was explicitly turned off. Unset counts as shown, so existing columns keep their
// children. The settings toggle writes `show_in_footer: false` when off; older pages may
// carry the legacy `navOptions.show_in_footer` (`""` when off). Top-level wins when set.
const isFooterChild = (d) => {
    if (d?.hide_in_nav) return false;
    const flag = d?.show_in_footer ?? d?.navOptions?.show_in_footer;
    return flag === undefined || flag === null || flag === 'show';
};

export const Footer = () => {
    const {dataItems, item} = React.useContext(PageContext);
    const {state: {display}} = React.useContext(ComponentContext);
    const parents = dataItems.filter(({parent, show_in_footer, navOptions,title}) => !parent && (navOptions?.show_in_footer === 'show' || show_in_footer === 'show'))
        // (
        //     title.toLowerCase().includes('at risk') ||
        //     title.toLowerCase().includes('hazards') ||
        //     title.toLowerCase().includes('planning') ||
        //     title.toLowerCase().includes('climate')
        // ))
    .map(parentItem => ({
        root: parentItem,
        children: dataItems.filter(child => child.parent === parentItem.id && isFooterChild(child))
    }));

    return (
        <div className={'my-2 flex flex-col gap-[8px] max-w-[1362px] mx-auto text-[#37576B]  overflow-hidden print:hidden'}>
            <div className={'p-[56px] md:h-[386px] md:max-h-[386px] md:min-h-[386px] bg-white flex flex-col md:flex-row flex-1 px-4 xl:px-[64px] rounded-[12px] shadow-md divide-x divide-[#E0EBF0] justify-center'}>
                {
                    parents.map(parent => (
                        <div key={parent.root.url_slug} className={'flex flex-col p-4 pl-[24px] gap-[12px] w-[282px] overflow-hidden'}>
                            <Link to={footerHref(parent.root)}
                                  className={'text-[#2D3E4C] font-[Oswald] font-medium text-[14px] leading-[14px] uppercase tracking-normal'}>
                                {parent.root.title}
                            </Link>
                            {
                                parent.children.filter((_, i) => i <= 5).map((child) =>
                                    <Link key={`/${child.url_slug}`} to={footerHref(child)} className={'text-[#37576B] font-normal text-[16px] leading-[22.4px] tracking-normal'}>
                                        {child.title}
                                    </Link>
                                )
                            }
                        </div>
                    ))
                }
            </div>

            <div className={'p-[16px] md:px-[25px] md:px-[56px] flex flex-col md:flex-row items-center justify-between md:h-[70px] md:max-h-[70px] md:min-h-[70px] bg-white flex flex-1 px-4 xl:px-[64px] rounded-[12px] shadow-md'}>
                <div>{display.disclaimer || '© 2024 MitigateNY, All Rights Reserved.'}</div>
                <div className={'flex gap-[24px] '}>
                    <Link to={display.privacyPolicyURL || "#"}>Privacy Policy</Link>
                    <Link to={display.termsURL || "#"}>Terms and Conditions</Link>
                </div>
            </div>
        </div>
    )
}

