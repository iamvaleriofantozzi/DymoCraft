#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreImage/CoreImage.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static void set_error(char *err_buf, size_t err_buf_len, const char *msg) {
    if (err_buf && err_buf_len > 0) {
        strncpy(err_buf, msg ? msg : "Errore sconosciuto", err_buf_len - 1);
        err_buf[err_buf_len - 1] = '\0';
    }
}

int dymocraft_remove_background(
    const uint8_t *input_data,
    size_t input_len,
    uint8_t **out_data,
    size_t *out_len,
    char *err_buf,
    size_t err_buf_len
) {
    if (!input_data || input_len == 0 || !out_data || !out_len) {
        set_error(err_buf, err_buf_len, "Dati immagine non validi.");
        return -1;
    }
    *out_data = NULL;
    *out_len = 0;

    @autoreleasepool {
        Class reqClass = NSClassFromString(@"VNGenerateForegroundInstanceMaskRequest");
        if (!reqClass) {
            set_error(err_buf, err_buf_len, "La rimozione dello sfondo richiede macOS 14 o successivo.");
            return -9;
        }

        NSData *data = [NSData dataWithBytesNoCopy:(void *)input_data length:input_len freeWhenDone:NO];
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithData:data options:@{}];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wunguarded-availability-new"
        VNGenerateForegroundInstanceMaskRequest *request = [[reqClass alloc] init];

        NSError *error = nil;
        BOOL ok = [handler performRequests:@[request] error:&error];
        if (!ok || error) {
            set_error(err_buf, err_buf_len, error.localizedDescription.UTF8String ?: "Analisi Vision fallita.");
            return -2;
        }

        VNInstanceMaskObservation *observation = request.results.firstObject;
        if (!observation) {
            set_error(err_buf, err_buf_len, "Nessun soggetto rilevato nell'immagine.");
            return -3;
        }

        CVPixelBufferRef maskedBuffer = [observation generateMaskedImageOfInstances:observation.allInstances
                                                                 fromRequestHandler:handler
                                                           croppedToInstancesExtent:NO
                                                                              error:&error];
#pragma clang diagnostic pop
        if (!maskedBuffer || error) {
            set_error(err_buf, err_buf_len, error.localizedDescription.UTF8String ?: "Generazione maschera fallita.");
            if (maskedBuffer) {
                CVPixelBufferRelease(maskedBuffer);
            }
            return -4;
        }

        CIImage *ciImage = [CIImage imageWithCVPixelBuffer:maskedBuffer];
        CIContext *context = [CIContext contextWithOptions:nil];
        CGImageRef cgImage = [context createCGImage:ciImage fromRect:ciImage.extent];
        CVPixelBufferRelease(maskedBuffer);

        if (!cgImage) {
            set_error(err_buf, err_buf_len, "Impossibile renderizzare l'immagine scontornata.");
            return -5;
        }

        NSMutableData *pngData = [NSMutableData data];
        CGImageDestinationRef dest = CGImageDestinationCreateWithData(
            (__bridge CFMutableDataRef)pngData,
            (__bridge CFStringRef)UTTypePNG.identifier,
            1,
            NULL
        );
        if (!dest) {
            CGImageRelease(cgImage);
            set_error(err_buf, err_buf_len, "Impossibile creare il codificatore PNG.");
            return -6;
        }

        CGImageDestinationAddImage(dest, cgImage, NULL);
        BOOL finalized = CGImageDestinationFinalize(dest);
        CFRelease(dest);
        CGImageRelease(cgImage);

        if (!finalized || pngData.length == 0) {
            set_error(err_buf, err_buf_len, "Codifica PNG fallita.");
            return -7;
        }

        uint8_t *buf = (uint8_t *)malloc(pngData.length);
        if (!buf) {
            set_error(err_buf, err_buf_len, "Memoria insufficiente.");
            return -8;
        }
        memcpy(buf, pngData.bytes, pngData.length);
        *out_data = buf;
        *out_len = pngData.length;
        return 0;
    }
}

void dymocraft_free_buffer(uint8_t *ptr) {
    if (ptr) {
        free(ptr);
    }
}
