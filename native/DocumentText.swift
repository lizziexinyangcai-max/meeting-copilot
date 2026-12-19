import Foundation
import PDFKit
import Vision

struct Part: Encodable {
    let location: String
    let text: String
}

do {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    var pages: [Part] = []
    if CommandLine.arguments.last == "pdf" {
        guard let document = PDFDocument(data: data), !document.isLocked, document.pageCount <= 500 else {
            throw CocoaError(.fileReadCorruptFile)
        }
        for index in 0..<document.pageCount {
            if let text = document.page(at: index)?.string, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                guard text.count <= 30_000 else { throw CocoaError(.fileReadTooLarge) }
                pages.append(Part(location: "第 \(index + 1) 页", text: text))
            }
        }
    } else {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["zh-Hans", "en-US"]
        try VNImageRequestHandler(data: data).perform([request])
        let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        if !text.isEmpty { pages.append(Part(location: "图片文字", text: text)) }
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(pages))
} catch {
    exit(1)
}
