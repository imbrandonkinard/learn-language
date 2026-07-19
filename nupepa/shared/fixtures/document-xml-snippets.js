/**
 * Minimal Veridian XML fixtures for parser tests (Ka Hoku-shaped ids).
 */
export const FIXTURE_DOCUMENT_XML = `<?xml version="1.0"?>
<Document>
  <DocumentContent>
    <ArrayOfPage>
      <Page>
        <PageMetadata>
          <PageID>KHP18620717-01.1.1</PageID>
          <PageNumber>1</PageNumber>
        </PageMetadata>
      </Page>
      <Page>
        <PageMetadata>
          <PageID>KHP18620717-01.1.2</PageID>
          <PageNumber>2</PageNumber>
        </PageMetadata>
      </Page>
    </ArrayOfPage>
    <ArrayOfLogicalSection>
      <LogicalSection>
        <LogicalSectionMetadata>
          <LogicalSectionID>KHP18620717-01.2.1</LogicalSectionID>
          <LogicalSectionTitle>Masthead</LogicalSectionTitle>
          <LogicalSectionType>MISCELLANEOUS</LogicalSectionType>
          <LogicalSectionFirstPageID>KHP18620717-01.1.1</LogicalSectionFirstPageID>
        </LogicalSectionMetadata>
      </LogicalSection>
      <LogicalSection>
        <LogicalSectionMetadata>
          <LogicalSectionID>KHP18620717-01.2.3</LogicalSectionID>
          <LogicalSectionTitle>Mooolelo no Hiiakaikapoliopele.</LogicalSectionTitle>
          <LogicalSectionType>ARTICLE</LogicalSectionType>
          <LogicalSectionFirstPageID>KHP18620717-01.1.1</LogicalSectionFirstPageID>
        </LogicalSectionMetadata>
      </LogicalSection>
    </ArrayOfLogicalSection>
  </DocumentContent>
  <DocumentMetadata>
    <DocumentTitle>Ka Hoku o ka Pakipika</DocumentTitle>
    <DocumentDate>18620717</DocumentDate>
  </DocumentMetadata>
  <PublicationMetadata>
    <PublicationTitle>Ka Hoku o ka Pakipika</PublicationTitle>
  </PublicationMetadata>
</Document>`;

export const FIXTURE_ARTICLE_XML = `<?xml version="1.0"?>
<LogicalSection>
  <LogicalSectionContent>
    <LogicalSectionTextHTML><![CDATA[<p>O ka moolelo no Hiiakaikapoliopele.</p><p>Helu ekahi.</p>]]></LogicalSectionTextHTML>
    <LogicalSectionImagesHTML><![CDATA[<img src="/images/clip.png"/>]]></LogicalSectionImagesHTML>
  </LogicalSectionContent>
  <LogicalSectionMetadata>
    <LogicalSectionID>KHP18620717-01.2.3</LogicalSectionID>
    <LogicalSectionTitle>Mooolelo no Hiiakaikapoliopele.</LogicalSectionTitle>
    <LogicalSectionType>ARTICLE</LogicalSectionType>
  </LogicalSectionMetadata>
</LogicalSection>`;
