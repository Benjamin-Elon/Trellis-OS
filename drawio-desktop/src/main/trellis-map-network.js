import {execFile} from 'node:child_process';
import path from 'node:path';
import {promisify} from 'node:util';

export const naipEndpoint='https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer/exportImage';
export const worldCoverRoot='https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/';
export const imageOptions='&bboxSR=3857&imageSR=3857&size=256,256&format=png32&bandIds=0,1,2&f=image';

// Never attach a renderer to this in-memory session. Only provider requests belong here.
export function allowedMapRequest(method,url) {
    if(typeof url!=='string') return false;
    if(method==='POST') return url==='https://api.imagery.hotosm.org/stac/search';
    if(method==='GET' && url.startsWith(naipEndpoint+'?bbox=') && url.endsWith(imageOptions)) {
        const values=url.slice(naipEndpoint.length+6,-imageOptions.length).split(',');
        const [w,s,e,n]=values.map(Number);
        return values.length===4 && values.every(v=>/^-?\d{1,8}\.\d{4}$/.test(v)) &&
            w<e && s<n && w>=-20037509 && e<=20037509 && s>=-20037509 && n<=20037509;
    }
    if(method==='GET' && url.startsWith(worldCoverRoot))
        return /^([NS][0-8]\d)\/ESA_WorldCover_10m_2021_v200_\1[EW](?:0\d\d|1[0-7]\d|180)_S2RGBNIR\.tif$/.test(url.slice(worldCoverRoot.length));
    return method==='GET' && (/^https:\/\/build\.protomaps\.com\/\d{8}\.pmtiles$/.test(url) ||
        /^https:\/\/tiles\.imagery\.hotosm\.org\/raster\/collections\/openaerialmap\/items\/[\w-]{1,96}\/tiles\/WebMercatorQuad\/\d+\/\d+\/\d+\.png\?assets=visual$/.test(url));
}

export function mapTransport(session) {
    let transport;
    return async (url,options)=>{
        if(!allowedMapRequest(options.method || 'GET',url)) throw Error('Map request blocked.');
        if(url.startsWith(worldCoverRoot)) {
            const range=/^bytes=(\d{1,10})-(\d{1,10})$/.exec(options.headers?.Range);
            if(!range || +range[2]<+range[1] || range[2]-range[1]>=4194304) throw Error('Invalid imagery range.');
        }
        if(!transport) {
            transport=session.fromPartition('trellis-regional-maps',{cache:false});
            transport.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,done)=>{
                done({cancel:!!details.webContents || !allowedMapRequest(details.method,details.url)});
            });
        }
        return transport.fetch(url,{...options,credentials:'omit',redirect:'error'});
    };
}

// Return only a cost classification. Never pass renderer input to PowerShell.
const query = `
$ErrorActionPreference = 'Stop'
$network = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetInternetConnectionProfile()
if ($null -eq $network) { 'unknown' }
else {
    $cost = $network.GetConnectionCost()
    if ($cost.Roaming -or $cost.OverDataLimit -or $cost.ApproachingDataLimit) { 'metered' }
    else { $cost.NetworkCostType.ToString() }
}`;

export async function windowsMapCost(run = promisify(execFile)) {
    try {
        const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const {stdout} = await run(exe, ['-NoLogo','-NoProfile','-NonInteractive','-Command',query],
            {windowsHide:true, timeout:5000, maxBuffer:4096});
        const cost = stdout.trim();
        if (cost === 'Unrestricted') return 'unmetered';
        if (['Fixed','Variable','metered'].includes(cost)) return 'metered';
    } catch { /* Windows PowerShell may be unavailable or restricted. */ }
    return 'unknown';
}

export function mapNetwork(online, probe = process.platform === 'win32' ? windowsMapCost : null) {
    let pending;
    return async (hint, changed) => {
        if (!online() || hint === 'offline') return 'offline';
        if (hint === 'metered') return 'metered';
        if (!probe) return hint === 'unmetered' ? hint : 'unknown';
        // Share simultaneous requests from multiple windows, never reuse a stale network result.
        if (!pending || changed) {
            const request = probe();
            pending = request;
            request.finally(() => { if (pending === request) pending = null; });
        }
        const cost = await pending;
        return online() ? cost : 'offline';
    };
}
