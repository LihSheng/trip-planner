import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SegmentedControl } from '@mantine/core';
import type { Place } from './types';

export type Locale = 'en' | 'zh-TW';

export type TranslationKey = keyof typeof translations.en;
type TranslationParams = Record<string, string | number>;

const zhRouteTranslations = {
  dayDefault: '使用當日預設', publicTransport: '大眾運輸', walk: '步行', bike: '自行車', car: '開車', taxi: '計程車', otherTransport: '其他', travelTo: '前往 {name}', routeDuration: '{minutes} 分鐘', routeDistance: '{distance} 公里', routeDetails: '路線詳情', routeLoading: '正在規劃路線…', routeMode: '交通方式', stayAt: '住宿地點', manageTimes: '管理時間', hideTimeManagement: '隱藏時間管理', plannedStop: '安排停靠點', lunchDinner: '午餐／晚餐 — 尚未決定', coffeeBreak: '咖啡休息 — 尚未決定', freeTime: '自由時間', customStop: '自訂停靠點', choosePlace: '選擇景點', renamePlannedStop: '重新命名停靠點',
} as const;

const plannerFocusTranslations = {
  en: {
    tripDays: 'Trip days', wholeTrip: 'Whole trip', wholeTripSummary: '{days} days · {stops} stops', openDay: 'Open {day}', activity: 'Activity',
    addToDay: 'Add to {day}', mealOrBreak: 'Meal or break', addFlight: 'Add flight', times: 'Times', checklist: 'Checklist', openTasks: '{count} to-dos',
    dayOptions: '{day} options', stayingAt: 'Staying at {name}', noStopsYet: 'No stops yet',
    copyDayText: 'Copy day text', copyPlan: 'Copy plan', dayCopied: 'Day {number} copied', dayCopiedMessage: 'Ready to paste into a chat.', copyIncludesTravel: 'Include travel between stops',
    mostly: 'Mostly', legsSummary: '{legs} legs · {minutes} min travel', fromHere: 'from here', inArea: 'in area', insideVenue: 'inside venue', nearby: 'nearby', outsideOpeningHours: 'Outside opening hours', shortTravelBy: '{minutes} min short for travel', bridgedFrom: 'from {name}',
    minTravel: '{minutes} min travel', stopsLabel: 'stops', minTravelLabel: 'min travel', markVisitedShort: 'Mark visited', visitedShort: 'Visited', kmDistance: '{km} km', fitStops: 'Fit stops in view', showOtherDays: 'Show other days', hideOtherDays: 'Hide other days', toggleLegend: 'Toggle legend', nextStop: 'Next: {name}', closeCard: 'Close', getDirections: 'Get directions', googleSearch: 'Google search', stopTimeline: 'Stop timeline', liveLocation: 'Your live location', mapControls: 'Map controls', defaultMode: 'default {mode}',
    makeFlexible: 'Make flexible', notFlexible: 'Not flexible', flexibleDays: 'Days this could fit', windowPassed: 'Window passed', flexibleSpotsForDay: 'Flexible spots: {names}',
    flexibleFitsToday: 'You’re free? {name} fits today', lastChance: 'Last chance', daysLeft: '{count} days left', openingHoursRange: 'Open {opensAt}–{closesAt}', goNow: 'Go now', notToday: 'Not today',
    flexibleAddedToday: 'Added to today', flexibleAddedTodayMessage: '{name} was added to today’s plan.', flexibleNotTodayMessage: '{name} won’t be suggested today.',
  },
  'zh-TW': {
    tripDays: '行程日期', wholeTrip: '整趟行程', wholeTripSummary: '{days} 天 · {stops} 個停靠點', openDay: '開啟{day}', activity: '活動紀錄',
    addToDay: '加入{day}', mealOrBreak: '用餐或休息', addFlight: '新增航班', times: '時間', checklist: '待辦清單', openTasks: '{count} 項待辦',
    dayOptions: '{day}選項', stayingAt: '住宿：{name}', noStopsYet: '尚無停靠點',
    copyDayText: '複製當日文字', copyPlan: '複製行程', dayCopied: '已複製第 {number} 天', dayCopiedMessage: '可以貼到聊天中分享。', copyIncludesTravel: '包含停靠點之間的交通',
    mostly: '主要', legsSummary: '{legs} 段 · 交通 {minutes} 分鐘', fromHere: '從此處起', inArea: '區域內', insideVenue: '場館內', nearby: '鄰近', outsideOpeningHours: '超出營業時間', shortTravelBy: '交通時間不足 {minutes} 分鐘', bridgedFrom: '從{name}出發',
    minTravel: '交通 {minutes} 分鐘', stopsLabel: '停靠點', minTravelLabel: '分鐘交通', markVisitedShort: '標記已造訪', visitedShort: '已造訪', kmDistance: '{km} 公里', fitStops: '縮放至所有停靠點', showOtherDays: '顯示其他日期', hideOtherDays: '隱藏其他日期', toggleLegend: '切換圖例', nextStop: '下一站：{name}', closeCard: '關閉', getDirections: '取得路線', googleSearch: 'Google 搜尋', stopTimeline: '停靠點時間軸', liveLocation: '你的即時位置', mapControls: '地圖控制', defaultMode: '預設{mode}',
    makeFlexible: '設為彈性行程', notFlexible: '取消彈性行程', flexibleDays: '可以安排的日期', windowPassed: '可安排的日期已過', flexibleSpotsForDay: '彈性景點：{names}',
    flexibleFitsToday: '有空檔嗎？今天可以去{name}', lastChance: '最後機會', daysLeft: '還有 {count} 天', openingHoursRange: '營業時間 {opensAt}–{closesAt}', goNow: '現在就去', notToday: '今天不去',
    flexibleAddedToday: '已加入今天', flexibleAddedTodayMessage: '{name} 已加入今天的行程。', flexibleNotTodayMessage: '今天不會再建議{name}。',
  },
} as const;

const transitTranslations = {
  en: {
    transitOptions: 'Transit options', legMinutesLabel: '{minutes} min, show transit options', transitChosenMark: 'chosen route', transitStaleMark: 'needs refresh',
    showTransit: 'Show transit', transitRefreshSuggested: 'refresh suggested', transitLoading: 'Finding transit options…', transitFind: 'Find routes', transitRefresh: 'Refresh',
    transitSavedOn: 'Saved {date}', transitStale: 'Stops or times changed since this was saved.', transitStaleChosen: 'Your chosen route still sets the travel time until you refresh.',
    transitChosenGone: 'Your chosen route isn’t offered any more.', transitNoSaved: 'No saved route yet.', transitEmpty: 'No transit routes found for this place or date.',
    transitLimitReached: 'You’ve used today’s transit lookups. More from {time}.', transitLimitReachedNoTime: 'You’ve used today’s transit lookups. Try again tomorrow.',
    transitBusy: 'Busy, try again in a minute.', transitOffline: 'You’re offline. Saved routes still work.', transitUnavailable: 'Transit lookup isn’t available right now.',
    transitLegGone: 'This leg has changed. Open it again from the plan.', transitIneligible: 'Transit options are only for public transport legs.',
    transitChoose: 'Choose', transitChosen: 'Chosen', transitUseEstimate: 'Use the estimate instead',
    transitCopyAll: 'Copy all', transitCopyOption: 'Copy option {number}', transitCopiedOption: 'Option {number} copied', transitCopiedAll: 'All {count} options copied',
    transitCopiedMessage: 'Ready to paste into a chat.',
    transitRouteChosen: 'Route chosen', transitRouteChosenMessage: 'Travel time is now {minutes} min.', transitRouteCleared: 'Route cleared', transitRouteClearedMessage: 'Travel time uses the estimate again.',
    transitOptionNumber: 'Option {number}', transitStops: '{count} stops', transitAttribution: 'Routes: {provider} · data sources', transitSampleData: 'Sample data',
    transitStepWalk: 'Walk', transitStepBus: 'Bus {line}', transitStepTram: 'Tram {line}', transitStepMetro: 'Metro {line}', transitStepRail: 'Train {line}',
    transitStepHighSpeedRail: 'High-speed rail {line}', transitStepFerry: 'Ferry {line}', transitStepCableCar: 'Cable car {line}', transitStepOther: 'Transit {line}',
  },
  'zh-TW': {
    transitOptions: '大眾運輸方案', legMinutesLabel: '{minutes} 分鐘，查看大眾運輸方案', transitChosenMark: '已選路線', transitStaleMark: '需要更新',
    showTransit: '查看大眾運輸', transitRefreshSuggested: '建議更新', transitLoading: '正在尋找大眾運輸方案…', transitFind: '搜尋路線', transitRefresh: '重新整理',
    transitSavedOn: '儲存於 {date}', transitStale: '儲存後停靠點或時間已變更。', transitStaleChosen: '在更新前，仍以你選擇的路線計算交通時間。',
    transitChosenGone: '你選擇的路線已不再提供。', transitNoSaved: '尚未儲存路線。', transitEmpty: '找不到此地點或日期的大眾運輸路線。',
    transitLimitReached: '今日的大眾運輸查詢次數已用完，{time} 起可再查詢。', transitLimitReachedNoTime: '今日的大眾運輸查詢次數已用完，請明天再試。',
    transitBusy: '目前忙碌中，請一分鐘後再試。', transitOffline: '目前離線，已儲存的路線仍可使用。', transitUnavailable: '目前無法查詢大眾運輸。',
    transitLegGone: '此路段已變更，請從行程重新開啟。', transitIneligible: '只有大眾運輸路段提供方案。',
    transitChoose: '選擇', transitChosen: '已選擇', transitUseEstimate: '改用預估時間',
    transitCopyAll: '全部複製', transitCopyOption: '複製方案 {number}', transitCopiedOption: '已複製方案 {number}', transitCopiedAll: '已複製全部 {count} 個方案',
    transitCopiedMessage: '可以貼到聊天中分享。',
    transitRouteChosen: '已選擇路線', transitRouteChosenMessage: '交通時間已改為 {minutes} 分鐘。', transitRouteCleared: '已取消路線', transitRouteClearedMessage: '交通時間改回預估值。',
    transitOptionNumber: '方案 {number}', transitStops: '{count} 站', transitAttribution: '路線：{provider} · 資料來源', transitSampleData: '範例資料',
    transitStepWalk: '步行', transitStepBus: '公車 {line}', transitStepTram: '路面電車 {line}', transitStepMetro: '捷運 {line}', transitStepRail: '火車 {line}',
    transitStepHighSpeedRail: '高鐵 {line}', transitStepFerry: '渡輪 {line}', transitStepCableCar: '纜車 {line}', transitStepOther: '大眾運輸 {line}',
  },
} as const;

const consentTranslations = {
  en: {
    consentTitle: 'Connect an app', consentLoading: 'Checking the request…', consentReturning: 'Taking you back to the app…',
    consentLoadFailed: 'Could not finish connecting the app', consentQuestion: '{app} asks to use your trip planner as you.',
    consentCanRead: 'See your trips and the trips shared with you.', consentCanChange: 'Create, change and delete those trips.',
    consentAccount: 'Account: {email}', consentReturnTo: 'After you answer, you go back to {host}.', consentAppSite: 'App website: {host}',
    consentWarning: 'Allow only if you started connecting this app yourself just now.', consentAllow: 'Allow', consentDeny: 'Deny',
    consentNeedsAccount: 'Sign in to connect an app', consentNeedsAccountHint: 'Demo mode has no account, so an app cannot use it. Sign in with your email to continue.',
    consentSignIn: 'Sign in with email',
  },
  'zh-TW': {
    consentTitle: '連接應用程式', consentLoading: '正在確認要求…', consentReturning: '正在返回應用程式…',
    consentLoadFailed: '無法完成連接應用程式', consentQuestion: '{app} 要求以你的身分使用行程規劃器。',
    consentCanRead: '查看你的行程與分享給你的行程。', consentCanChange: '建立、修改及刪除這些行程。',
    consentAccount: '帳號：{email}', consentReturnTo: '回覆後會返回 {host}。', consentAppSite: '應用程式網站：{host}',
    consentWarning: '只有在你剛剛自行開始連接此應用程式時才允許。', consentAllow: '允許', consentDeny: '拒絕',
    consentNeedsAccount: '請登入以連接應用程式', consentNeedsAccountHint: '示範模式沒有帳號，應用程式無法使用。請使用電子郵件登入以繼續。',
    consentSignIn: '使用電子郵件登入',
  },
} as const;

const translations = {
  en: {
    ...plannerFocusTranslations.en,
    ...transitTranslations.en,
    ...consentTranslations.en,
    language: 'Language', english: 'English', traditionalChinese: '繁中',
    loadingTrip: 'Loading your synchronized trip…', restoringTrip: 'Restoring your trip…', stopsCount: '{count} stops',
    startsSummary: 'Starts {date} · {days} days · {places} places',
    loading: 'Loading', saving: 'Saving…', saved: 'Saved', syncFailed: 'Sync failed',
    syncDescription: 'Your itinerary is synchronized with Supabase.', offline: 'Offline', offlineCopy: 'Showing the last saved copy', addPlace: 'Add place', tripSettings: 'Trip settings', moreActions: 'More trip actions',
    localDemoData: 'Local demo data', cloudStatus: 'Cloud status: {status}', exportItinerary: 'Export itinerary', copyItineraryText: 'Copy itinerary text',
    preparingExcel: 'Preparing Excel…', excelWorkbook: 'Excel workbook (.xls)', preparingNote: 'Preparing note…', markdownNote: 'Markdown note (.md)', jsonBackup: 'JSON backup (.json)',
    resetDemoData: 'Reset demo data', signInToSync: 'Sign in to sync', signOut: 'Sign out',
    excelExported: 'Excel itinerary exported', markdownExported: 'Markdown note exported', latestScheduleDownloaded: 'The latest synchronized schedule was downloaded.', exportFailed: 'Export failed', unableExport: 'Unable to export the itinerary.', noSynchronizedTrip: 'No synchronized trip was found.',
    placesOfInterest: 'Places of interest', placesCount: '{shown} of {total} places', searchPlaceRegion: 'Search a place or region', searchPlaces: 'Search places', noPlacesFilter: 'No places match this filter.', all: 'All', landmark: 'Landmark', nature: 'Nature', culture: 'Culture', food: 'Food', shopping: 'Shopping', relaxation: 'Relaxation', accommodation: 'Hotel / dormitory', airport: 'Airport', station: 'Rail / bus station', transit: 'Transit point',
    editPlace: 'Edit place', deletePlace: 'Delete place', actionsFor: 'Actions for {name}', markVisited: 'Mark {name} as visited', noNotes: 'No notes added yet.', selectPlace: 'Select a map marker or place card to see its notes.',
    itinerary: 'Itinerary', itineraryHint: 'Drag places between days to shape your route.', addDay: 'Add day', day: 'Day {number}', expandDay: 'Expand day', collapseDay: 'Collapse day', removeDay: 'Remove day', stopsVisited: '{stops} stops · {visited} visited', dayTitle: 'Day {number} title', dropPlace: 'Drop a place here', emptyDayHint: 'Drag a place here or tap + to add.', moveToDay: 'Move to day…',
    unscheduled: 'Unscheduled', spots: '{count} spots', expandUnscheduled: 'Expand unscheduled places', collapseUnscheduled: 'Collapse unscheduled places', unscheduledHint: 'Ideas ready to be placed into a day', dropPlacesLater: 'Drop places here to plan them later',
    tripWorkspace: 'Trip workspace', workspaceHint: 'Explore on the map or fine-tune the full itinerary board.', map: 'Map', today: 'Today', planner: 'Planner', expenses: 'Expenses', details: 'Details', places: 'Places', selectedPlace: 'Selected place', addFirstPlace: 'Add your first place', navigation: 'Trip planner navigation',
    deletePlaceQuestion: 'Delete place?', removePlaceConfirm: 'Remove {name} from the map and every itinerary day?', assignedVisits: 'Assigned planner visits ({count})', noPlannerVisits: 'This place is not assigned in the planner.', removePlaceAndVisits: 'Remove place and {count} visits', cancel: 'Cancel',
    removeDayQuestion: 'Remove day?', removeDayConfirm: 'Remove Day {number}? Its {count} stops will be moved to Unscheduled.',
    placeUpdated: 'Place updated', placeSaved: '{name} was saved.', placeAdded: 'Place added', placeReady: '{name} is ready to schedule.', placeRemoved: 'Place removed', placeDeleted: '{name} was deleted.', dayRemoved: 'Day removed', stopsMoved: '{count} stops moved to Unscheduled.', itineraryCopied: 'Itinerary copied', itineraryCopiedMessage: 'Plain text itinerary copied to your clipboard.', copyFailed: 'Copy failed', clipboardDenied: 'Your browser did not allow clipboard access.', demoRestored: 'Demo restored', demoRestoredMessage: 'The sample trip has been reset.',
    openRoute: 'Open route', fullScreenMap: 'Full screen map', exitFullScreen: 'Exit full screen', openFullScreenMap: 'Open full screen map', noPlacesView: 'No places in this view', addOrMovePlace: 'Add a place or move one into this itinerary day.', completeOverview: 'Complete trip overview', visiblePlaces: '{count} places visible', unscheduledPlaces: 'Unscheduled places', untitledDay: 'Untitled day', stop: 'Stop {number}', addItineraryDay: 'Add itinerary day', itineraryDaySelector: 'Itinerary day selector',
    tripName: 'Trip name', startDate: 'Start date', saveTrip: 'Save trip', enterTripName: 'Enter a trip name', chooseStartDate: 'Choose a start date',
    searchForPlace: 'Search for a place', searchExample: 'e.g. Raohe Night Market', searchDisabled: 'Add a Geoapify API key to enable search', searchDescription: 'Search places anywhere and fill the coordinates automatically.', placeName: 'Place name', regionCity: 'Region or city', cityPlaceholder: 'Taipei', category: 'Category', placeType: 'Place type', typePlace: 'Place', typeHotel: 'Hotel', typeAirport: 'Airport', typeStation: 'Rail / bus station', typeTransit: 'Transit point', latitude: 'Latitude', longitude: 'Longitude', opensAt: 'Opens', closesAt: 'Closes', notes: 'Notes', notesPlaceholder: 'Food to try, ideal visiting time, transport notes…', addToUnscheduled: 'Add to unscheduled', saveChanges: 'Save changes', enterPlaceName: 'Enter a place name', enterRegion: 'Enter a region or city', validLatitude: 'Use a valid latitude', validLongitude: 'Use a valid longitude',
    openTaiwanTrip: 'Open your trip planner', signInHint: 'Sign in with the same email on your laptop and mobile to keep every trip synchronized.', supabaseMissing: 'Supabase is not configured', supabaseMissingHint: 'Add the Vite Supabase environment variables before deploying the application.', signInFailed: 'Sign-in failed', signInSuccess: 'Signed in', signInSuccessHint: 'Welcome back. Your trip planner is ready.', checkEmail: 'Check your email', checkEmailHint: 'Open the sign-in link on this device. You can close this message after the planner opens.', emailAddress: 'Email address', emailSignIn: 'Email me a sign-in link', demoMode: 'Continue in demo mode', demoHint: 'Demo changes are saved only in this browser and are not synchronized.', allStopsVisited: 'All stops visited', dayDefault: 'Use day default', publicTransport: 'Public transport', walk: 'Walk', bike: 'Cycling', car: 'Driving', taxi: 'Taxi', otherTransport: 'Other', travelTo: 'Travel to {name}', routeDuration: '{minutes} min', routeDistance: '{distance} km', routeDetails: 'Route details', routeLoading: 'Planning route…', routeMode: 'Transport mode', stayAt: 'Stay at', manageTimes: 'Manage times', hideTimeManagement: 'Hide time management', plannedStop: 'Plan stop', lunchDinner: 'Lunch / dinner — undecided', coffeeBreak: 'Coffee break — undecided', freeTime: 'Free time', customStop: 'Custom stop', choosePlace: 'Choose place', renamePlannedStop: 'Rename planned stop',
    todayLeaveBy: 'Leave by {leaveAt} to reach {place} before {arriveBy} · {mode} {minutes} min', todayLeaveByNoTravel: 'Be at {place} by {arriveBy}', todayLeaveNow: 'Leave now · {place} by {arriveBy}', todayOpensAt: '{place} opens at {time}',
    checkInDate: 'Check-in date',
    checkOutDate: 'Check-out date',
    undo: 'Undo', movedStop: 'Stop moved', movedStopMessage: '{name} was moved.', stopSkipped: 'Stop skipped', stopCompleted: 'Stop completed', stopStatusSaved: 'Today’s stop status was saved.', taskMoved: 'Task moved', taskMovedMessage: '“{text}” moved to today.',
  },
  'zh-TW': {
    language: '語言', english: 'English', traditionalChinese: '繁中', loadingTrip: '正在載入同步行程…', restoringTrip: '正在還原行程…', stopsCount: '{count} 個停靠點', startsSummary: '{date} 出發 · {days} 天 · {places} 個景點', loading: '載入中', saving: '儲存中…', saved: '已儲存', syncFailed: '同步失敗', syncDescription: '你的行程已與 Supabase 同步。', offline: '離線', offlineCopy: '顯示最後儲存的版本', addPlace: '新增景點', tripSettings: '行程設定', moreActions: '更多行程操作', localDemoData: '本機示範資料', cloudStatus: '雲端狀態：{status}', exportItinerary: '匯出行程', copyItineraryText: '複製行程文字', preparingExcel: '正在準備 Excel…', excelWorkbook: 'Excel 活頁簿（.xls）', preparingNote: '正在準備筆記…', markdownNote: 'Markdown 筆記（.md）', jsonBackup: 'JSON 備份（.json）', resetDemoData: '重設示範資料', signInToSync: '登入以同步', signOut: '登出', excelExported: 'Excel 行程已匯出', markdownExported: 'Markdown 筆記已匯出', latestScheduleDownloaded: '最新的同步行程已下載。', exportFailed: '匯出失敗', unableExport: '無法匯出行程。', noSynchronizedTrip: '找不到同步行程。', placesOfInterest: '景點清單', placesCount: '{shown} / {total} 個景點', searchPlaceRegion: '搜尋景點或地區', searchPlaces: '搜尋景點', noPlacesFilter: '沒有符合篩選的景點。', all: '全部', landmark: '地標', nature: '自然', culture: '文化', food: '美食', shopping: '購物', relaxation: '休閒', editPlace: '編輯景點', deletePlace: '刪除景點', actionsFor: '{name} 的操作', markVisited: '標記 {name} 已造訪', noNotes: '尚未新增備註。', selectPlace: '選取地圖標記或景點卡片以查看備註。', itinerary: '行程規劃', itineraryHint: '在不同天之間拖曳景點，安排你的路線。', addDay: '新增一天', day: '第 {number} 天', expandDay: '展開日期', collapseDay: '收合日期', removeDay: '移除日期', stopsVisited: '{stops} 個停靠點 · 已造訪 {visited} 個', allStopsVisited: '所有停靠點皆已造訪', dayTitle: '第 {number} 天標題', dropPlace: '將景點拖曳至此', emptyDayHint: '將景點拖曳至此，或點按 + 新增。', moveToDay: '移至其他天…', unscheduled: '未排程', spots: '{count} 個景點', expandUnscheduled: '展開未排程景點', collapseUnscheduled: '收合未排程景點', unscheduledHint: '準備放入行程的景點靈感', dropPlacesLater: '將景點拖曳至此，稍後安排', tripWorkspace: '行程工作區', workspaceHint: '在地圖探索，或微調完整行程看板。', map: '地圖', planner: '規劃表', details: '詳細資料', places: '景點', selectedPlace: '選取的景點', addFirstPlace: '新增第一個景點', navigation: '行程規劃導覽', deletePlaceQuestion: '刪除景點？', removePlaceConfirm: '要從地圖和所有行程日期移除 {name} 嗎？', cancel: '取消', removeDayQuestion: '移除日期？', removeDayConfirm: '要移除第 {number} 天嗎？其中 {count} 個停靠點會移至未排程。', placeUpdated: '景點已更新', placeSaved: '{name} 已儲存。', placeAdded: '景點已新增', placeReady: '{name} 已準備安排。', placeRemoved: '景點已移除', placeDeleted: '{name} 已刪除。', dayRemoved: '日期已移除', stopsMoved: '{count} 個停靠點已移至未排程。', itineraryCopied: '行程已複製', itineraryCopiedMessage: '純文字行程已複製到剪貼簿。', copyFailed: '複製失敗', clipboardDenied: '瀏覽器不允許存取剪貼簿。', demoRestored: '示範已還原', demoRestoredMessage: '示範行程已重設。', openRoute: '開啟路線', fullScreenMap: '全螢幕地圖', exitFullScreen: '離開全螢幕', openFullScreenMap: '開啟全螢幕地圖', noPlacesView: '此檢視沒有景點', addOrMovePlace: '新增景點，或將景點移入這個行程日期。', completeOverview: '完整行程總覽', visiblePlaces: '{count} 個景點', unscheduledPlaces: '未排程景點', untitledDay: '未命名日期', stop: '第 {number} 個停靠點', addItineraryDay: '新增行程日期', itineraryDaySelector: '行程日期選擇器', tripName: '行程名稱', startDate: '開始日期', saveTrip: '儲存行程', enterTripName: '請輸入行程名稱', chooseStartDate: '請選擇開始日期', searchForPlace: '搜尋景點', searchExample: '例如：饒河街觀光夜市', searchDisabled: '新增 Geoapify API 金鑰以啟用搜尋', searchDescription: '搜尋任何地點並自動填入座標。', placeName: '景點名稱', regionCity: '地區或城市', cityPlaceholder: '台北', category: '類別', placeType: '地點類型', typePlace: '景點', typeHotel: '住宿', typeAirport: '機場', typeStation: '火車／公車站', typeTransit: '轉乘點', latitude: '緯度', longitude: '經度', opensAt: '開放時間', closesAt: '結束時間', notes: '備註', notesPlaceholder: '想吃的美食、適合造訪時間、交通備註…', addToUnscheduled: '加入未排程', saveChanges: '儲存變更', enterPlaceName: '請輸入景點名稱', enterRegion: '請輸入地區或城市', validLatitude: '請輸入有效緯度', validLongitude: '請輸入有效經度', openTaiwanTrip: '開啟你的行程規劃器', signInHint: '使用相同電子郵件登入筆電與手機，讓所有行程保持同步。', supabaseMissing: '尚未設定 Supabase', supabaseMissingHint: '部署應用程式前，請加入 Vite Supabase 環境變數。', signInFailed: '登入失敗', signInSuccess: '登入成功', signInSuccessHint: '歡迎回來，你的行程規劃器已準備就緒。', checkEmail: '請查收電子郵件', checkEmailHint: '請在此裝置開啟登入連結。行程開啟後即可關閉此訊息。', emailAddress: '電子郵件地址', emailSignIn: '寄送登入連結給我', demoMode: '繼續使用示範模式', demoHint: '示範模式變更只會儲存在此瀏覽器，不會同步。',
    accommodation: '住宿／宿舍', airport: '機場', station: '火車／公車站', transit: '轉乘點', assignedVisits: '已安排的行程停靠點（{count}）', noPlannerVisits: '此景點尚未安排至行程。', removePlaceAndVisits: '移除景點與 {count} 個停靠點',
    todayLeaveBy: '請於 {leaveAt} 前出發，{arriveBy} 前抵達{place} · {mode} {minutes} 分鐘', todayLeaveByNoTravel: '請於 {arriveBy} 前抵達{place}', todayLeaveNow: '立即出發 · {arriveBy} 前抵達{place}', todayOpensAt: '{place} {time} 開門',
    checkInDate: '入住日期',
    checkOutDate: '退房日期',
    undo: '復原', movedStop: '停靠點已移動', movedStopMessage: '{name} 已移動。', stopSkipped: '已略過停靠點', stopCompleted: '已完成停靠點', stopStatusSaved: '今日停靠點狀態已儲存。', taskMoved: '待辦已移動', taskMovedMessage: '「{text}」已移至今天。',
    expenses: '支出',
    today: '今天',
    ...zhRouteTranslations,
    ...plannerFocusTranslations['zh-TW'],
    ...transitTranslations['zh-TW'],
    ...consentTranslations['zh-TW'],
  },
} as const;

interface I18nValue { locale: Locale; setLocale: (locale: Locale) => void; t: (key: TranslationKey, params?: TranslationParams) => string; }
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('trip-planner-locale') as Locale) || 'en');
  useEffect(() => { localStorage.setItem('trip-planner-locale', locale); document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant-TW' : 'en'; }, [locale]);
  const value = useMemo(() => ({
    locale,
    setLocale,
    t: (key: TranslationKey, params: TranslationParams = {}) => {
      let text: string = translations[locale][key] as string;
      Object.entries(params).forEach(([name, replacement]) => {
        text = text.replace(`{${name}}`, String(replacement));
      });
      return text;
    },
  }), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() { const value = useContext(I18nContext); if (!value) throw new Error('useI18n must be used inside I18nProvider.'); return value; }

export function categoryLabel(t: I18nValue['t'], category: string) {
  const key = ({ Landmark: 'landmark', Nature: 'nature', Culture: 'culture', Food: 'food', Shopping: 'shopping', Relaxation: 'relaxation', Accommodation: 'accommodation', Airport: 'airport', Station: 'station', Transit: 'transit' } as Record<string, TranslationKey>)[category];
  return key ? t(key) : category;
}

/** The name a stop shows: a placeholder still named after its kind ('meal', 'coffee', ...) gets the translated preset label. */
export function placeName(t: I18nValue['t'], place: Pick<Place, 'name' | 'placeholderKind'>) {
  if (!place.placeholderKind || place.name !== place.placeholderKind) return place.name;
  return place.placeholderKind === 'meal' ? t('lunchDinner') : place.placeholderKind === 'coffee' ? t('coffeeBreak') : place.placeholderKind === 'free-time' ? t('freeTime') : t('customStop');
}

export function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  return <SegmentedControl aria-label={t('language')} size="xs" value={locale} onChange={(value) => setLocale(value as Locale)} data={[{ label: 'EN', value: 'en' }, { label: t('traditionalChinese'), value: 'zh-TW' }]} />;
}
