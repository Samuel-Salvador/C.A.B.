export namespace main {
	
	export class EngineStatus {
	    ready: boolean;
	    ytDlpPath: string;
	    ffmpegPath: string;
	    userHomeDir: string;
	    defaultDownloadDir: string;
	
	    static createFrom(source: any = {}) {
	        return new EngineStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ready = source["ready"];
	        this.ytDlpPath = source["ytDlpPath"];
	        this.ffmpegPath = source["ffmpegPath"];
	        this.userHomeDir = source["userHomeDir"];
	        this.defaultDownloadDir = source["defaultDownloadDir"];
	    }
	}
	export class EnqueueRequest {
	    url: string;
	    format: string;
	    quality: string;
	    qualityLabel: string;
	    outputDir: string;
	    title: string;
	    uploader: string;
	    thumbnail: string;
	    durationString: string;
	
	    static createFrom(source: any = {}) {
	        return new EnqueueRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.url = source["url"];
	        this.format = source["format"];
	        this.quality = source["quality"];
	        this.qualityLabel = source["qualityLabel"];
	        this.outputDir = source["outputDir"];
	        this.title = source["title"];
	        this.uploader = source["uploader"];
	        this.thumbnail = source["thumbnail"];
	        this.durationString = source["durationString"];
	    }
	}
	export class ErrorReportRequest {
	    source: string;
	    userMessage: string;
	    errorMessage: string;
	    context: string;
	
	    static createFrom(source: any = {}) {
	        return new ErrorReportRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.userMessage = source["userMessage"];
	        this.errorMessage = source["errorMessage"];
	        this.context = source["context"];
	    }
	}
	export class QueueItem {
	    id: string;
	    url: string;
	    title: string;
	    uploader: string;
	    thumbnail: string;
	    durationString: string;
	    format: string;
	    quality: string;
	    qualityLabel: string;
	    outputDir: string;
	    status: string;
	    percent: number;
	    speed: string;
	    eta: string;
	    detail: string;
	    filePath: string;
	    errorMessage: string;
	    createdAt: string;
	
	    static createFrom(source: any = {}) {
	        return new QueueItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.url = source["url"];
	        this.title = source["title"];
	        this.uploader = source["uploader"];
	        this.thumbnail = source["thumbnail"];
	        this.durationString = source["durationString"];
	        this.format = source["format"];
	        this.quality = source["quality"];
	        this.qualityLabel = source["qualityLabel"];
	        this.outputDir = source["outputDir"];
	        this.status = source["status"];
	        this.percent = source["percent"];
	        this.speed = source["speed"];
	        this.eta = source["eta"];
	        this.detail = source["detail"];
	        this.filePath = source["filePath"];
	        this.errorMessage = source["errorMessage"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class VideoInfo {
	    id: string;
	    title: string;
	    uploader: string;
	    duration: number;
	    durationString: string;
	    thumbnail: string;
	    viewCount: number;
	    webpageUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new VideoInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.uploader = source["uploader"];
	        this.duration = source["duration"];
	        this.durationString = source["durationString"];
	        this.thumbnail = source["thumbnail"];
	        this.viewCount = source["viewCount"];
	        this.webpageUrl = source["webpageUrl"];
	    }
	}
	export class VideoMakerRequest {
	    images: string[];
	    durationPerImage: number;
	    aspectRatio: string;
	    audioPath: string;
	    loopAudio: boolean;
	    outputDir: string;
	    fileName: string;
	
	    static createFrom(source: any = {}) {
	        return new VideoMakerRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.images = source["images"];
	        this.durationPerImage = source["durationPerImage"];
	        this.aspectRatio = source["aspectRatio"];
	        this.audioPath = source["audioPath"];
	        this.loopAudio = source["loopAudio"];
	        this.outputDir = source["outputDir"];
	        this.fileName = source["fileName"];
	    }
	}

}

