use super::types::*;
use ipp::{
    attribute::IppAttribute,
    operation::builder::IppOperationBuilder,
    parser::IppParser,
    payload::IppPayload,
    prelude::Uri,
    request::IppRequestResponse,
    value::{IppName, IppValue},
};
use std::{
    io::{Cursor, Read},
    time::Duration,
};
use url::Url;

fn invalid() -> AppError {
    AppError::new(
        "INVALID_IPP_URI",
        "Inserisci un indirizzo ipp:// o ipps:// con il percorso della coda.",
    )
}

fn endpoint(input: &str) -> Result<(Url, Uri), AppError> {
    let source = Url::parse(input.trim()).map_err(|_| invalid())?;
    let scheme = match source.scheme() {
        "ipp" => "http",
        "ipps" => "https",
        _ => return Err(invalid()),
    };
    if source.host().is_none()
        || !source.username().is_empty()
        || source.password().is_some()
        || source.path().len() < 2
        || source.query().is_some()
        || source.fragment().is_some()
    {
        return Err(invalid());
    }
    let authority = &source[url::Position::BeforeHost..url::Position::AfterPort];
    let port = if source.port().is_none() { ":631" } else { "" };
    let target = Url::parse(&format!("{scheme}://{authority}{port}{}", source.path()))
        .map_err(|_| invalid())?;
    let uri = source.as_str().parse().map_err(|_| invalid())?;
    Ok((target, uri))
}

async fn send(
    target: Url,
    request: impl Into<IppRequestResponse>,
    submitting: bool,
) -> Result<IppRequestResponse, AppError> {
    let network_error = |error: String| {
        if submitting {
            AppError::new(
                "SUBMISSION_UNKNOWN",
                format!("Controlla la coda IPP prima di ristampare. {error}"),
            )
        } else {
            AppError::new("IPP_UNAVAILABLE", error)
        }
    };
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .danger_accept_invalid_certs(true)
        .no_proxy()
        .build()
        .map_err(AppError::io)?;
    let mut body = Vec::new();
    let request = request.into();
    let request_id = request.header().request_id;
    request
        .into_read()
        .read_to_end(&mut body)
        .map_err(AppError::io)?;
    let mut response = client
        .post(target)
        .header("content-type", "application/ipp")
        .body(body)
        .send()
        .await
        .map_err(|error| network_error(error.to_string()))?;
    if !response.status().is_success() {
        return Err(network_error(format!(
            "Risposta HTTP {}.",
            response.status()
        )));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| network_error(error.to_string()))?
    {
        if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err(network_error("Risposta IPP troppo grande.".into()));
        }
        bytes.extend(chunk);
    }
    let result = IppParser::new(Cursor::new(bytes))
        .parse()
        .map_err(|error| network_error(error.to_string()))?;
    if result.header().request_id != request_id {
        return Err(network_error("ID della risposta IPP inatteso.".into()));
    }
    if !result.header().status_code().is_success() {
        return Err(AppError::new(
            "IPP_REJECTED",
            format!("La coda ha risposto {:?}", result.header().status_code()),
        ));
    }
    Ok(result)
}

fn attribute<'a>(response: &'a IppRequestResponse, name: &str) -> Option<&'a IppValue> {
    response
        .attributes()
        .groups()
        .iter()
        .find_map(|group| group.get(name))
        .map(IppAttribute::value)
}

fn keyword(value: Option<&IppValue>, expected: &str) -> bool {
    match value {
        Some(IppValue::Array(values)) => values.iter().any(|value| keyword(Some(value), expected)),
        Some(IppValue::Keyword(value)) => value.as_str() == expected,
        Some(IppValue::MimeMediaType(value)) => value.as_str() == expected,
        _ => false,
    }
}

async fn inspect(input: &str) -> Result<(Destination, IppRequestResponse), AppError> {
    let (target, uri) = endpoint(input)?;
    let request = IppOperationBuilder::get_printer_attributes(uri)
        .attributes([
            "printer-name",
            "printer-state",
            "document-format-supported",
            "media-col-default",
            "media-source-supported",
            "print-scaling-supported",
        ])
        .build()
        .map_err(AppError::io)?;
    let queue = target.path().rsplit('/').next().unwrap_or("").to_owned();
    let result = send(target, request, false).await?;
    let right = queue.eq_ignore_ascii_case("DymoCraft_Right");
    let left = queue.eq_ignore_ascii_case("DymoCraft_Left");
    let label = match attribute(&result, "printer-name") {
        Some(IppValue::NameWithoutLanguage(name)) => name.as_str().to_owned(),
        _ => queue.clone(),
    };
    let media_sources = attribute(&result, "media-source-supported");
    let has_twin_rolls =
        keyword(media_sources, "left") && keyword(media_sources, "right");
    let (rolls, default_roll) = if right {
        (vec![Roll::Right], Some(Roll::Right))
    } else if left {
        (vec![Roll::Left], Some(Roll::Left))
    } else if has_twin_rolls {
        (vec![Roll::Left, Roll::Right], Some(Roll::Right))
    } else {
        (vec![Roll::None], None)
    };
    let online = !matches!(attribute(&result, "printer-state"), Some(IppValue::Enum(5)));
    Ok((
        Destination {
            id: input.trim().into(),
            queue,
            label: format!("{label} · LAN"),
            transport: "ipp",
            rolls,
            default_roll,
            online,
        },
        result,
    ))
}

pub async fn destination(input: &str) -> Result<Destination, AppError> {
    inspect(input).await.map(|(destination, _)| destination)
}

pub async fn submit(request: PrintRequest) -> Result<String, AppError> {
    let (destination, attrs) = inspect(&request.destination_id).await?;
    if !destination.rolls.contains(&request.roll) {
        return Err(AppError::new(
            "ROLL_UNAVAILABLE",
            "La coda LAN non espone questa bobina.",
        ));
    }
    let (target, uri) = endpoint(&request.destination_id)?;
    let mut operation =
        IppOperationBuilder::print_job(uri, IppPayload::new(Cursor::new(request.pdf_bytes)))
            .document_format("application/pdf")
            .job_title(format!("DymoCraft {}", request.request_id))
            .attribute(IppAttribute::new(
                IppName::new_truncated("copies"),
                IppValue::Integer(1),
            ));
    if keyword(attribute(&attrs, "print-scaling-supported"), "none") {
        operation = operation.attribute(IppAttribute::new(
            IppName::new_truncated("print-scaling"),
            IppValue::new_keyword("none").map_err(AppError::io)?,
        ));
    }
    let mut media_col = std::collections::BTreeMap::new();
    if request.page_width_um > 0 && request.page_height_um > 0 {
        let x_dim = ((request.page_width_um + 5) / 10).clamp(1, i32::MAX as i64) as i32;
        let y_dim = ((request.page_height_um + 5) / 10).clamp(1, i32::MAX as i64) as i32;
        media_col.insert(
            IppName::new_truncated("media-size"),
            IppValue::Collection(std::collections::BTreeMap::from([
                (
                    IppName::new_truncated("x-dimension"),
                    IppValue::Integer(x_dim),
                ),
                (
                    IppName::new_truncated("y-dimension"),
                    IppValue::Integer(y_dim),
                ),
            ])),
        );
    }
    if let Some(slot) = match request.roll {
        Roll::Left => Some("left"),
        Roll::Right => Some("right"),
        Roll::None => None,
    } {
        media_col.insert(
            IppName::new_truncated("media-source"),
            IppValue::new_keyword(slot).map_err(AppError::io)?,
        );
    }
    if !media_col.is_empty() {
        operation = operation.attribute(IppAttribute::new(
            IppName::new_truncated("media-col"),
            IppValue::Collection(media_col),
        ));
    }
    let result = send(target, operation.build().map_err(AppError::io)?, true).await?;
    match attribute(&result, "job-id") {
        Some(IppValue::Integer(id)) if *id > 0 => Ok(format!("{}#{id}", destination.id)),
        _ => Err(AppError::new(
            "SUBMISSION_UNKNOWN",
            "La coda non ha restituito un ID. Controllala prima di ristampare.",
        )),
    }
}

fn job(token: &str) -> Result<(Url, Uri, i32), AppError> {
    let (input, id) = token.rsplit_once('#').ok_or_else(invalid)?;
    let id = id
        .parse::<i32>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or_else(invalid)?;
    let (target, uri) = endpoint(input)?;
    Ok((target, uri, id))
}

pub async fn status(token: &str) -> Result<String, AppError> {
    let (target, uri, id) = job(token)?;
    let response = send(
        target,
        IppOperationBuilder::get_job_attributes(uri, id)
            .build()
            .map_err(AppError::io)?,
        false,
    )
    .await?;
    let status = match attribute(&response, "job-state") {
        Some(IppValue::Enum(3)) => "in coda",
        Some(IppValue::Enum(4)) => "sospeso",
        Some(IppValue::Enum(5)) => "in elaborazione",
        Some(IppValue::Enum(6)) => "elaborazione interrotta",
        Some(IppValue::Enum(7)) => "annullato",
        Some(IppValue::Enum(8)) => "interrotto",
        Some(IppValue::Enum(9)) => "completato secondo la coda",
        _ => "stato non disponibile",
    };
    Ok(status.into())
}

pub async fn cancel(token: &str) -> Result<(), AppError> {
    let (target, uri, id) = job(token)?;
    send(
        target,
        IppOperationBuilder::cancel_job(uri, id)
            .build()
            .map_err(AppError::io)?,
        false,
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalizes_transport_without_dropping_the_queue_or_port() {
        assert_eq!(
            endpoint("ipps://pi.local:9443/printers/DymoCraft_Right")
                .unwrap()
                .0
                .as_str(),
            "https://pi.local:9443/printers/DymoCraft_Right"
        );
        assert_eq!(
            endpoint("ipp://pi.local/printers/DymoCraft_Right")
                .unwrap()
                .0
                .port(),
            Some(631)
        );
        assert!(endpoint("http://pi.local/printers/a").is_err());
        assert!(endpoint("ipp://user:pass@pi.local/printers/a").is_err());
    }
}

#[cfg(test)]
mod transport_tests {
    use super::*;
    use ipp::model::{DelimiterTag, Operation, StatusCode};
    use std::{
        collections::BTreeMap,
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };

    #[test]
    fn prints_a_single_copy_queries_and_cancels_the_same_job() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let uri = format!(
            "ipp://{}/printers/DymoCraft_Right",
            listener.local_addr().unwrap()
        );
        let server = std::thread::spawn(move || {
            use DelimiterTag::{JobAttributes, PrinterAttributes};
            let operations = [
                Operation::GetPrinterAttributes,
                Operation::PrintJob,
                Operation::GetJobAttributes,
                Operation::CancelJob,
            ];
            for operation in operations {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    assert!(reader.read_line(&mut line).unwrap() > 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = value.trim().parse().unwrap();
                    }
                }
                let mut bytes = vec![0; length];
                reader.read_exact(&mut bytes).unwrap();
                let input = IppParser::new(Cursor::new(bytes)).parse().unwrap();
                assert_eq!(input.header().operation_or_status, operation as i16);
                let mut response = IppRequestResponse::new_response(
                    input.header().version,
                    StatusCode::SuccessfulOk,
                    input.header().request_id,
                )
                .unwrap();
                let mut add = |group, name, value| {
                    response.attributes_mut().add(
                        group,
                        IppAttribute::new(IppName::new_truncated(name), value),
                    )
                };
                match operation {
                    Operation::GetPrinterAttributes => {
                        let dimensions = BTreeMap::from([
                            (
                                IppName::new_truncated("x-dimension"),
                                IppValue::Integer(2500),
                            ),
                            (
                                IppName::new_truncated("y-dimension"),
                                IppValue::Integer(2500),
                            ),
                        ]);
                        add(
                            PrinterAttributes,
                            "media-col-default",
                            IppValue::Collection(BTreeMap::from([(
                                IppName::new_truncated("media-size"),
                                IppValue::Collection(dimensions),
                            )])),
                        );
                        add(
                            PrinterAttributes,
                            "document-format-supported",
                            IppValue::new_mime_media_type("application/pdf").unwrap(),
                        );
                        add(
                            PrinterAttributes,
                            "print-scaling-supported",
                            IppValue::new_keyword("none").unwrap(),
                        );
                    }
                    Operation::PrintJob => {
                        assert!(matches!(
                            attribute(&input, "copies"),
                            Some(IppValue::Integer(1))
                        ));
                        assert!(keyword(
                            attribute(&input, "document-format"),
                            "application/pdf"
                        ));
                        assert!(keyword(attribute(&input, "print-scaling"), "none"));
                        let mut pdf = Vec::new();
                        input.into_payload().read_to_end(&mut pdf).unwrap();
                        assert_eq!(pdf, b"%PDF-1.7 proof");
                        add(JobAttributes, "job-id", IppValue::Integer(30));
                    }
                    Operation::GetJobAttributes | Operation::CancelJob => {
                        assert!(matches!(
                            attribute(&input, "job-id"),
                            Some(IppValue::Integer(30))
                        ));
                        add(JobAttributes, "job-state", IppValue::Enum(3));
                    }
                    _ => unreachable!(),
                }
                let body = response.to_bytes();
                write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).unwrap();
                socket.write_all(&body).unwrap();
            }
        });
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let job = submit(PrintRequest {
                request_id: "proof".into(),
                destination_id: uri,
                roll: Roll::Right,
                page_width_um: 25_400,
                page_height_um: 25_400,
                pdf_bytes: b"%PDF-1.7 proof".to_vec(),
            })
            .await
            .unwrap();
            assert!(job.ends_with("#30"));
            assert_eq!(status(&job).await.unwrap(), "in coda");
            cancel(&job).await.unwrap();
        });
        server.join().unwrap();
    }
}
